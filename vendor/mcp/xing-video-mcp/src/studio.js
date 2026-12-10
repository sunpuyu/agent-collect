import fsp from 'node:fs/promises';
import path from 'node:path';
import { XingVideoError, isTerminal } from './xing-api.js';
import { redact } from './redact.js';

const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function compact(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new XingVideoError('等待已被取消'));
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new XingVideoError('等待已被取消'));
    }
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

function safeTaskId(taskId) {
  const id = String(taskId || '').trim();
  if (!TASK_ID_PATTERN.test(id)) throw new XingVideoError(`task_id 不合法：${id || '(空)'}`);
  return id;
}

/**
 * Orchestrates submit / poll / download on top of the API client and the
 * local task store.
 */
export class Studio {
  constructor({ api, store, outputDir, pollSeconds = 5, logger }) {
    this.api = api;
    this.store = store;
    this.outputDir = outputDir;
    this.pollMs = pollSeconds * 1000;
    this.logger = logger;
    this.downloads = new Map();
  }

  async submit(input) {
    const created = await this.api.create(input);
    const parameters = created.body.parameters || {};
    const media = created.body.input.media || [];
    return this.store.upsert(
      compact({
        taskId: created.taskId,
        status: String(created.status || 'PENDING').toUpperCase(),
        prompt: String(input.prompt).slice(0, 1000),
        model: created.body.model,
        resolution: parameters.resolution,
        ratio: parameters.ratio,
        duration: parameters.duration,
        seed: parameters.seed,
        promptExtend: parameters.prompt_extend,
        watermark: parameters.watermark,
        hasFirstFrame: media.some((item) => item.type === 'first_frame'),
        hasLastFrame: media.some((item) => item.type === 'last_frame'),
        requestId: created.requestId,
      }),
    );
  }

  async refresh(taskId) {
    const id = safeTaskId(taskId);
    const remote = await this.api.query(id);
    const patch = {
      taskId: id,
      status: remote.status,
      requestId: remote.requestId || undefined,
      videoUrl: remote.videoUrl || undefined,
      error:
        remote.status === 'FAILED'
          ? { code: String(remote.code || ''), message: redact(remote.message || '任务失败') }
          : null,
    };
    const record = await this.store.upsert(compact(patch));
    return { remote, record };
  }

  async ensureDownload(taskId, { force = false } = {}) {
    const id = safeTaskId(taskId);
    const running = this.downloads.get(id);
    if (running) return running;
    const job = this.#download(id, force).finally(() => this.downloads.delete(id));
    this.downloads.set(id, job);
    return job;
  }

  async #download(id, force) {
    let record = await this.store.get(id);
    if (!record) throw new XingVideoError(`本地没有任务 ${id} 的记录`);
    if (record.filePath && !force) {
      try {
        const stat = await fsp.stat(record.filePath);
        if (stat.size > 0) return { ...record, bytes: stat.size };
      } catch {
        // Fall through and download again.
      }
    }
    const { remote } = await this.refresh(id);
    if (remote.status !== 'SUCCEEDED') {
      throw new XingVideoError(`任务状态为 ${remote.status}，暂不能下载`);
    }
    const videoUrl = remote.videoUrl || record.videoUrl;
    if (!videoUrl) throw new XingVideoError('任务已成功，但接口没有返回 video_url');
    const destination = path.join(this.outputDir, `${id}.mp4`);
    const result = await this.api.download(id, videoUrl, destination);
    return this.store.upsert(
      compact({
        taskId: id,
        videoUrl,
        filePath: result.path,
        bytes: result.bytes,
      }),
    );
  }

  /**
   * Poll until terminal, the timeout expires, or the client cancels.
   */
  async wait(taskId, { timeoutMs = 120_000, download = true, signal, onProgress } = {}) {
    const id = safeTaskId(taskId);
    const deadline = Date.now() + Math.max(1_000, timeoutMs);
    let attempts = 0;
    let remote;
    let record;

    for (;;) {
      if (signal?.aborted) throw new XingVideoError('等待已被取消');
      attempts += 1;
      ({ remote, record } = await this.refresh(id));
      await onProgress?.({ attempts, status: remote.status, record });
      if (isTerminal(remote.status)) break;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return { timedOut: true, attempts, remote, record, downloadError: null };
      }
      await sleep(Math.min(this.pollMs, remaining), signal);
    }

    let downloadError = null;
    if (remote.status === 'SUCCEEDED' && download) {
      try {
        record = await this.ensureDownload(id);
      } catch (error) {
        downloadError = redact(error?.message || String(error));
        this.logger?.warn?.(`下载失败 ${id}: ${downloadError}`);
      }
    }
    return { timedOut: false, attempts, remote, record, downloadError };
  }

  async list(limit = 20, { refresh = false } = {}) {
    const records = await this.store.list(limit);
    if (!refresh) return records;
    const pending = records.filter((item) => !isTerminal(String(item.status || '').toUpperCase())).slice(0, 5);
    await Promise.allSettled(pending.map((item) => this.refresh(item.taskId)));
    return this.store.list(limit);
  }
}
