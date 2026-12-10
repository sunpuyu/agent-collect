import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Default gateway root. */
export const DEFAULT_BASE_URL = 'https://api-maas.teleai.com.cn';
/** Submit path from the official curl example (model name is Xing-Video2.1). */
export const DEFAULT_SUBMIT_PATH = '/aipaas/mllm/v1/xingchenVideoGen/video-synthesis';
/** Alternate submit path from the same document's interface table. */
export const ALT_SUBMIT_PATH = '/v1/services/aigc/video-generation/video-synthesis';
/** Task polling path. */
export const DEFAULT_TASKS_PATH = '/v1/tasks';
/** Static proxy prefix that turns `output.video_url` into a downloadable URL. */
export const DEFAULT_FILE_PROXY = '/aipaas-file/lm';
/** Model identifier accepted by the submit endpoint. */
export const DEFAULT_MODEL = 'Xing-Video2.1';

export const RESOLUTIONS = ['720P', '480P'];
export const RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'];
export const MEDIA_TYPES = ['first_frame', 'last_frame'];

export class XingVideoError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'XingVideoError';
    this.status = details.status ?? 0;
    this.code = details.code ?? '';
    this.requestId = details.requestId ?? '';
    this.traceId = details.traceId ?? '';
  }
}

function pickMessage(payload, fallback) {
  if (!payload || typeof payload !== 'object') return fallback;
  return (
    payload.message ||
    payload.msg ||
    payload.error?.message ||
    (typeof payload.error === 'string' ? payload.error : '') ||
    fallback
  );
}

function errorDetails(payload) {
  if (!payload || typeof payload !== 'object') return {};
  return {
    code: String(payload.code ?? payload.respCode ?? ''),
    requestId: String(payload.requestId ?? payload.request_id ?? ''),
    traceId: String(payload.traceId ?? ''),
  };
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 500) };
  }
}

function assertOk(response, payload) {
  if (!response.ok) {
    throw new XingVideoError(pickMessage(payload, `HTTP ${response.status}`), {
      status: response.status,
      ...errorDetails(payload),
    });
  }
  // Business validation errors come back as HTTP 200 with a non-empty `code`.
  const code = payload?.code;
  const failed = payload?.success === false || (code !== undefined && code !== null && String(code) !== '' && String(code) !== '0' && String(code) !== '200');
  if (failed && !payload?.output?.task_id) {
    throw new XingVideoError(pickMessage(payload, '请求失败'), { status: response.status, ...errorDetails(payload) });
  }
}

function normalizeNumber(value, name, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new XingVideoError(`${name} 必须是数字`);
  if (n < min || n > max) throw new XingVideoError(`${name} 必须在 ${min} 到 ${max} 之间`);
  return n;
}

function assertImageUrl(value, label) {
  let parsed;
  try {
    parsed = new URL(String(value));
  } catch {
    throw new XingVideoError(`${label} 不是合法 URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new XingVideoError(`${label} 必须是 http(s) 公网图片地址`);
  }
  return parsed.toString();
}

/**
 * Thin client for the Xing-Video2.0 (model `Xing-Video2.1`) submit + task-query protocol.
 */
export class XingVideoApi {
  constructor(options = {}) {
    this.baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.submitPath = options.submitPath || DEFAULT_SUBMIT_PATH;
    this.tasksPath = options.tasksPath || DEFAULT_TASKS_PATH;
    this.fileProxy = options.fileProxy || DEFAULT_FILE_PROXY;
    this.model = options.model || DEFAULT_MODEL;
    this.getApiKey = options.getApiKey;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  async key() {
    const key = (await this.getApiKey?.())?.trim();
    if (!key) {
      throw new XingVideoError('尚未配置 API Key，请先在「视频工坊」面板中保存 Xing-Video2.0 的 API Key。');
    }
    return key;
  }

  async request(pathname, init = {}) {
    const key = await this.key();
    const url = `${this.baseUrl}${pathname}`;
    const signal = init.signal ?? AbortSignal.timeout(this.timeoutMs);
    let response;
    try {
      response = await this.fetchImpl(url, {
        ...init,
        signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          ...(init.headers || {}),
        },
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new XingVideoError('请求超时，请稍后重试');
      }
      throw new XingVideoError(`网络请求失败：${error?.message || error}`);
    }
    const payload = await readJson(response);
    assertOk(response, payload);
    return { payload, response };
  }

  buildBody(input = {}) {
    const prompt = String(input.prompt ?? '').trim();
    if (!prompt) throw new XingVideoError('prompt 不能为空');
    const cjk = (prompt.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
    if (cjk > 2500) throw new XingVideoError('prompt 过长（中文最多 2500 字）');
    if (prompt.length > 5000) throw new XingVideoError('prompt 过长（最多 5000 个非中文字符）');

    const media = [];
    const first = input.firstFrameUrl ?? input.imageUrl;
    if (first) media.push({ type: 'first_frame', url: assertImageUrl(first, '首帧图片') });
    if (input.lastFrameUrl) media.push({ type: 'last_frame', url: assertImageUrl(input.lastFrameUrl, '尾帧图片') });
    if (media.length > 2) throw new XingVideoError('最多只能提供一张首帧和一张尾帧');

    const parameters = {};
    if (input.resolution) {
      const resolution = String(input.resolution).toUpperCase();
      if (!RESOLUTIONS.includes(resolution)) throw new XingVideoError(`resolution 仅支持 ${RESOLUTIONS.join(' / ')}`);
      parameters.resolution = resolution;
    }
    if (input.ratio) {
      const ratio = String(input.ratio);
      if (!RATIOS.includes(ratio)) throw new XingVideoError(`ratio 仅支持 ${RATIOS.join(' / ')}`);
      // Documented as text-to-video only; with images the service adapts the
      // aspect ratio itself, so do not send a conflicting value.
      if (media.length === 0) parameters.ratio = ratio;
    }
    if (input.duration !== undefined && input.duration !== null && input.duration !== '') {
      parameters.duration = normalizeNumber(input.duration, 'duration', 5, 15);
    }
    if (input.seed !== undefined && input.seed !== null && input.seed !== '') {
      const seed = Math.trunc(Number(input.seed));
      if (!(seed === -1 || (seed >= 0 && seed <= 2147483647))) {
        throw new XingVideoError('seed 必须是 -1 或 0~2147483647 的整数');
      }
      parameters.seed = seed;
    }
    if (input.promptExtend !== undefined) parameters.prompt_extend = Boolean(input.promptExtend);
    if (input.watermark !== undefined) parameters.watermark = Boolean(input.watermark);

    const body = { model: this.model, input: { prompt } };
    if (media.length) body.input.media = media;
    if (Object.keys(parameters).length) body.parameters = parameters;
    return body;
  }

  async create(input) {
    const body = this.buildBody(input);
    const paths = [this.submitPath, ALT_SUBMIT_PATH].filter((value, index, all) => value && all.indexOf(value) === index);
    let lastError;
    for (const path of paths) {
      try {
        const { payload } = await this.request(path, {
          method: 'POST',
          body: JSON.stringify(body),
        });
        const taskId = payload?.output?.task_id;
        if (!taskId) throw new XingVideoError(pickMessage(payload, '提交成功但未返回 task_id'), errorDetails(payload));
        return {
          taskId: String(taskId),
          status: payload?.output?.task_status || 'PENDING',
          requestId: payload?.request_id || '',
          body,
          raw: payload,
        };
      } catch (error) {
        lastError = error;
        // A 404 means this deployment exposes the other documented route.
        if (error?.status === 404 && path !== paths[paths.length - 1]) continue;
        throw error;
      }
    }
    throw lastError ?? new XingVideoError('提交失败');
  }

  async query(taskId) {
    const id = String(taskId || '').trim();
    if (!id) throw new XingVideoError('task_id 不能为空');
    const { payload } = await this.request(`${this.tasksPath}/${encodeURIComponent(id)}`, { method: 'GET' });
    const output = payload?.output || {};
    return {
      taskId: String(output.task_id || id),
      status: String(output.task_status || 'UNKNOWN').toUpperCase(),
      videoUrl: output.video_url || '',
      origPrompt: output.orig_prompt || '',
      actualPrompt: output.actual_prompt || '',
      submitTime: output.submit_time || '',
      scheduledTime: output.scheduled_time || '',
      endTime: output.end_time || '',
      code: output.code || payload?.code || '',
      message: output.message || payload?.message || '',
      usage: payload?.usage || null,
      requestId: payload?.request_id || '',
      raw: payload,
    };
  }

  resolveVideoUrl(videoUrl) {
    const value = String(videoUrl || '');
    if (!value) return '';
    if (/^https?:\/\//i.test(value)) return value;
    return `${this.baseUrl}${this.fileProxy}${value.startsWith('/') ? '' : '/'}${value}`;
  }

  async download(taskId, videoUrl, destination) {
    const url = this.resolveVideoUrl(videoUrl);
    if (!url) throw new XingVideoError('没有可下载的视频地址');
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    const temp = `${destination}.part`;
    const signal = AbortSignal.timeout(30 * 60_000);
    let response;
    try {
      // The signed proxy URL normally needs no credential; retry with the API
      // key only when the proxy explicitly rejects the anonymous request.
      response = await this.fetchImpl(url, { signal });
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel().catch(() => {});
        const key = await this.key();
        response = await this.fetchImpl(url, { headers: { Authorization: `Bearer ${key}` }, signal });
      }
    } catch (error) {
      throw new XingVideoError(`下载失败：${error?.message || error}`);
    }
    if (!response.ok || !response.body) {
      throw new XingVideoError(`下载失败：HTTP ${response.status}`);
    }
    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(temp));
    await fsp.rename(temp, destination);
    const stat = await fsp.stat(destination);
    return { path: destination, bytes: stat.size };
  }
}

export function isTerminal(status) {
  return status === 'SUCCEEDED' || status === 'FAILED' || status === 'UNKNOWN';
}
