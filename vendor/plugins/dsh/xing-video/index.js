import fsp from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  XingVideoApi,
  XingVideoError,
  RESOLUTIONS,
  RATIOS,
  DEFAULT_BASE_URL,
  DEFAULT_SUBMIT_PATH,
  DEFAULT_TASKS_PATH,
  DEFAULT_MODEL,
} from './src/xing-api.js';
import { TaskStore } from './src/task-store.js';

export const name = 'xing-video';
export const inject = ['tools', 'credentials', 'webServer', 'connection'];

const ROUTE_PREFIX = '/xing-video';
const MEDIA_PREFIX = `${ROUTE_PREFIX}/media`;
const API_KEY = 'xing-video/api-key';

function parameterSchema(table) {
  const properties = {};
  const required = [];
  for (const [name, spec] of Object.entries(table)) {
    const { required: isRequired, ...rest } = spec;
    properties[name] = rest;
    if (isRequired) required.push(name);
  }
  const schema = { type: 'object', additionalProperties: false, properties };
  if (required.length) schema.required = required;
  return schema;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readConfig(config = {}) {
  return {
    baseUrl: config.baseUrl || DEFAULT_BASE_URL,
    submitPath: config.submitPath || DEFAULT_SUBMIT_PATH,
    tasksPath: config.tasksPath || DEFAULT_TASKS_PATH,
    model: config.model || DEFAULT_MODEL,
    pollIntervalMs: Number(config.pollIntervalMs ?? 3000),
    pollTimeoutMs: Number(config.pollTimeoutMs ?? 600_000),
    dataDir: config.dataDir || path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'xing-video'),
  };
}

function reject(ctx, req) {
  try {
    const rejection = ctx.connection?.requestRejection?.(req);
    if (rejection) return rejection;
  } catch {
    /* fall through to the origin check */
  }
  return isTrusted(ctx, req) ? 0 : 403;
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

function isTrusted(ctx, req) {
  if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const expected = ctx.webServer.getOrigin();
    return new URL(origin).origin === new URL(expected).origin;
  } catch {
    return false;
  }
}

async function readJsonBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new XingVideoError('请求体过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new XingVideoError('请求体不是合法 JSON');
  }
}

function publicTask(task) {
  if (!task) return null;
  return {
    id: task.id,
    prompt: task.prompt,
    status: task.status,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    submittedAt: task.submittedAt,
    finishedAt: task.finishedAt,
    parameters: task.parameters || {},
    media: task.media || [],
    model: task.model,
    requestId: task.requestId || '',
    videoUrl: task.videoUrl || '',
    localFile: task.localFile || '',
    usage: task.usage || null,
    code: task.code || '',
    message: task.message || task.downloadError || '',
    downloadError: task.downloadError || '',
  };
}

class Studio {
  constructor({ api, store, dataDir, pollIntervalMs, pollTimeoutMs }) {
    this.api = api;
    this.store = store;
    this.dataDir = dataDir;
    this.pollIntervalMs = Math.max(1000, pollIntervalMs || 3000);
    this.pollTimeoutMs = Math.max(10_000, pollTimeoutMs || 600_000);
    this.videosDir = path.join(dataDir, 'videos');
  }

  async ready() {
    await this.store.load();
    return this;
  }

  list(limit = 50) {
    return this.store.list().slice(0, limit);
  }

  get(id) {
    return this.store.get(id);
  }

  async create(input) {
    await this.ready();
    const result = await this.api.create(input);
    const now = Date.now();
    const task = {
      id: result.taskId,
      prompt: String(input.prompt).trim(),
      model: result.body.model,
      parameters: result.body.parameters || {},
      media: result.body.input?.media || [],
      status: result.status,
      createdAt: now,
      updatedAt: now,
      submittedAt: now,
      requestId: result.requestId,
      videoUrl: '',
      localFile: '',
      usage: null,
      code: '',
      message: '',
    };
    await this.store.upsert(task);
    return task;
  }

  async refresh(id) {
    await this.ready();
    const task = this.store.get(String(id));
    if (!task) throw new XingVideoError(`没有找到任务 ${id}`);
    const result = await this.api.query(id);
    task.status = result.status;
    task.updatedAt = Date.now();
    if (result.videoUrl) task.videoUrl = result.videoUrl;
    if (result.usage) task.usage = result.usage;
    if (result.actualPrompt) task.actualPrompt = result.actualPrompt;
    if (result.endTime) task.finishedAt = task.finishedAt || Date.now();
    if (result.status === 'FAILED') {
      task.code = result.code || '';
      task.message = result.message || result.code || '生成失败';
    } else if (result.status === 'SUCCEEDED') {
      task.message = '';
    }
    await this.store.upsert(task);
    return task;
  }

  async refreshAll() {
    await this.ready();
    const active = this.store.list().filter((t) => t.status === 'PENDING' || t.status === 'RUNNING');
    const results = [];
    for (const task of active) {
      try {
        results.push(await this.refresh(task.id));
      } catch (error) {
        results.push({ ...task, message: error?.message || String(error) });
      }
    }
    return results;
  }

  async ensureDownload(id) {
    await this.ready();
    let task = this.store.get(String(id));
    if (!task) throw new XingVideoError(`没有找到任务 ${id}`);
    if (task.status !== 'SUCCEEDED') throw new XingVideoError(`任务尚未成功（当前 ${task.status}）`);
    if (task.localFile && (await fsp.stat(task.localFile).then((s) => s.size > 0).catch(() => false))) {
      task.downloadError = '';
      return task;
    }
    if (!task.videoUrl) task = await this.refresh(id);
    if (!task.videoUrl) throw new XingVideoError('任务没有返回视频地址');
    const destination = path.join(this.videosDir, `${task.id}.mp4`);
    try {
      await this.api.download(task.id, task.videoUrl, destination);
      task.localFile = destination;
      task.downloadError = '';
    } catch (error) {
      task.downloadError = error?.message || String(error);
      await this.store.upsert(task);
      throw error;
    }
    await this.store.upsert(task);
    return task;
  }

  async wait(id, timeoutMs = this.pollTimeoutMs) {
    await this.ready();
    const deadline = Date.now() + timeoutMs;
    let task = this.store.get(String(id));
    if (!task) throw new XingVideoError(`没有找到任务 ${id}`);
    while (true) {
      task = await this.refresh(id);
      if (task.status === 'SUCCEEDED') {
        try {
          return await this.ensureDownload(id);
        } catch (error) {
          // The generation succeeded; a download failure must not hide the result.
          task.downloadError = error?.message || String(error);
          return task;
        }
      }
      if (task.status === 'FAILED' || task.status === 'UNKNOWN') return task;
      if (Date.now() >= deadline) {
        task.message = `等待超时（${Math.round(timeoutMs / 1000)} 秒），任务仍在执行；可稍后用同一 task_id 继续查询。`;
        return task;
      }
      await sleep(this.pollIntervalMs);
    }
  }

  async remove(id) {
    await this.ready();
    const task = this.store.get(String(id));
    if (!task) return false;
    if (task.localFile) await fsp.rm(task.localFile, { force: true }).catch(() => {});
    return this.store.remove(id);
  }
}

function toolRender(text) {
  return [{ type: 'text', text }];
}

export function apply(ctx, rawConfig) {
  const cfg = readConfig(rawConfig);
  const store = new TaskStore(path.join(cfg.dataDir, 'tasks.json'));
  const api = new XingVideoApi({
    baseUrl: cfg.baseUrl,
    submitPath: cfg.submitPath,
    tasksPath: cfg.tasksPath,
    model: cfg.model,
    getApiKey: async () => {
      const record = await ctx.credentials.readRecord(API_KEY);
      return record?.kind === 'api-key' ? record.key : undefined;
    },
  });
  const studio = new Studio({
    api,
    store,
    dataDir: cfg.dataDir,
    pollIntervalMs: cfg.pollIntervalMs,
    pollTimeoutMs: cfg.pollTimeoutMs,
  });

  const tools = [
    {
      name: 'xing_video_create',
      description: 'Create an asynchronous Xing-Video2.0 (Xing-Video2.1) video generation task. Supply up to one first-frame and one last-frame image URL; without images it is text-to-video. Returns a task_id; poll it with xing_video_status or block with xing_video_wait.',
      parameters: {
        prompt: { type: 'string', required: true, description: 'Video description; up to 2500 Chinese characters or 5000 non-CJK characters.' },
        firstFrameUrl: { type: 'string', description: 'Public image URL used as the exact first frame.' },
        lastFrameUrl: { type: 'string', description: 'Public image URL used as the exact last frame.' },
        duration: { type: 'number', description: 'Seconds, 5 to 15; defaults to 5.' },
        ratio: { type: 'string', enum: RATIOS, description: 'Aspect ratio; only applies to text-to-video, images adapt automatically. Defaults to 16:9.' },
        resolution: { type: 'string', enum: RESOLUTIONS, description: 'Output resolution tier; defaults to 720P.' },
        seed: { type: 'integer', description: '-1 for random, or 0 to 2147483647.' },
        promptExtend: { type: 'boolean', description: 'Let the model rewrite the prompt; defaults to true.' },
        watermark: { type: 'boolean', description: 'Add a visible watermark; defaults to false.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            taskId: { type: 'string' },
            status: { type: 'string' },
          },
          required: ['taskId', 'status'],
        },
        render: (_args, value) => toolRender(`Task ${value.taskId} created with status ${value.status}.`),
      },
      async execute(args) {
        const task = await studio.create({
          prompt: args.prompt,
          firstFrameUrl: args.firstFrameUrl,
          lastFrameUrl: args.lastFrameUrl,
          duration: args.duration,
          ratio: args.ratio,
          resolution: args.resolution,
          seed: args.seed,
          promptExtend: args.promptExtend,
          watermark: args.watermark,
        });
        return { taskId: task.id, status: task.status };
      },
    },
    {
      name: 'xing_video_status',
      description: 'Query one Xing-Video2.0 task once, without blocking. Returns status, video URL, usage, and any failure message.',
      parameters: {
        taskId: { type: 'string', required: true, description: 'The task_id returned by xing_video_create.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            taskId: { type: 'string' },
            status: { type: 'string' },
            videoUrl: { type: 'string' },
            message: { type: 'string' },
          },
          required: ['taskId', 'status'],
        },
        render: (_args, value) => toolRender(`Task ${value.taskId}: ${value.status}${value.message ? ` — ${value.message}` : ''}`),
      },
      async execute(args) {
        const task = await studio.refresh(args.taskId);
        return {
          taskId: task.id,
          status: task.status,
          videoUrl: task.videoUrl || '',
          message: task.message || '',
        };
      },
    },
    {
      name: 'xing_video_wait',
      description: 'Poll a Xing-Video2.0 task until it succeeds or fails, then download the MP4 into the local studio folder. Bounded by timeoutSec; on timeout it returns the current state and the task keeps running upstream — reuse the same task_id instead of resubmitting.',
      parameters: {
        taskId: { type: 'string', required: true, description: 'The task_id returned by xing_video_create.' },
        timeoutSec: { type: 'integer', description: 'Maximum wait in seconds; defaults to 600.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            taskId: { type: 'string' },
            status: { type: 'string' },
            localFile: { type: 'string' },
            message: { type: 'string' },
          },
          required: ['taskId', 'status'],
        },
        render: (_args, value) => toolRender(
          value.status === 'SUCCEEDED' && value.localFile
            ? `Video ready: ${value.localFile}`
            : `Task ${value.taskId}: ${value.status}${value.message ? ` — ${value.message}` : ''}`,
        ),
      },
      async execute(args) {
        const timeout = Math.min(30 * 60_000, Math.max(10_000, Number(args.timeoutSec ?? 600) * 1000));
        const task = await studio.wait(args.taskId, timeout);
        return {
          taskId: task.id,
          status: task.status,
          localFile: task.localFile || '',
          message: task.message || task.downloadError || '',
        };
      },
    },
    {
      name: 'xing_video_download',
      description: 'Download an already successful Xing-Video2.0 task into the local studio folder and return the file path. Re-running is safe; an existing file is reused.',
      parameters: {
        taskId: { type: 'string', required: true, description: 'The task_id returned by xing_video_create.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            taskId: { type: 'string' },
            localFile: { type: 'string' },
          },
          required: ['taskId', 'localFile'],
        },
        render: (_args, value) => toolRender(`Saved to ${value.localFile}`),
      },
      async execute(args) {
        const task = await studio.ensureDownload(args.taskId);
        return { taskId: task.id, localFile: task.localFile };
      },
    },
    {
      name: 'xing_video_list',
      description: 'List video tasks recorded in this DSH profile, newest first, with status and local file paths.',
      parameters: {
        limit: { type: 'integer', description: 'Maximum rows; defaults to 10.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            tasks: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  taskId: { type: 'string' },
                  status: { type: 'string' },
                  prompt: { type: 'string' },
                  localFile: { type: 'string' },
                },
                required: ['taskId', 'status', 'prompt'],
              },
            },
          },
          required: ['tasks'],
        },
        render: (_args, value) => toolRender(value.tasks.length
          ? value.tasks.map((t) => `${t.taskId}  ${t.status}  ${t.prompt.slice(0, 60)}`).join('\n')
          : 'No video tasks recorded yet.'),
      },
      async execute(args) {
        await studio.ready();
        const limit = Math.max(1, Math.min(100, Number(args.limit ?? 10)));
        return {
          tasks: studio.list(limit).map((t) => ({
            taskId: t.id,
            status: t.status,
            prompt: t.prompt,
            localFile: t.localFile || '',
          })),
        };
      },
    },
  ];

  for (const definition of tools) {
    ctx.effect(() => ctx.tools.register({
      ...definition,
      parameters: parameterSchema(definition.parameters),
    }));
  }

  // ---- Web API used by the panel ----

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/api/state`,
    async handler(req, res) {
      const denied = reject(ctx, req);
      if (denied) return sendJson(res, denied, { ok: false, message: 'forbidden' });
      try {
        await studio.ready();
        const info = await ctx.credentials.describeRecord(API_KEY);
        sendJson(res, 200, {
          ok: true,
          configured: Boolean(info?.configured),
          keySource: info?.kind || '',
          writable: Boolean(info?.writable),
          config: { model: cfg.model, pollIntervalMs: cfg.pollIntervalMs },
          tasks: studio.list(100).map(publicTask),
        });
      } catch (error) {
        sendJson(res, 500, { ok: false, message: error?.message || String(error) });
      }
    },
  }));

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/api/key`,
    async handler(req, res) {
      const denied = reject(ctx, req);
      if (denied) return sendJson(res, denied, { ok: false, message: 'forbidden' });
      try {
        if (req.method === 'DELETE') {
          await ctx.credentials.deleteRecord(API_KEY);
          return sendJson(res, 200, { ok: true, configured: false });
        }
        const body = await readJsonBody(req);
        const key = String(body.key || '').trim();
        if (!key) return sendJson(res, 400, { ok: false, message: 'API Key 不能为空' });
        await ctx.credentials.modifyRecord(API_KEY, async () => ({ kind: 'api-key', key }));
        return sendJson(res, 200, { ok: true, configured: true });
      } catch (error) {
        sendJson(res, 400, { ok: false, message: error?.message || String(error) });
      }
    },
  }));

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/api/create`,
    async handler(req, res) {
      const denied = reject(ctx, req);
      if (denied) return sendJson(res, denied, { ok: false, message: 'forbidden' });
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, message: 'method not allowed' });
      try {
        const body = await readJsonBody(req);
        const task = await studio.create(body);
        sendJson(res, 200, { ok: true, task: publicTask(task) });
      } catch (error) {
        sendJson(res, 400, { ok: false, message: error?.message || String(error) });
      }
    },
  }));

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/api/refresh`,
    async handler(req, res) {
      const denied = reject(ctx, req);
      if (denied) return sendJson(res, denied, { ok: false, message: 'forbidden' });
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, message: 'method not allowed' });
      try {
        const body = await readJsonBody(req);
        if (body.all) {
          await studio.refreshAll();
        } else if (body.taskId) {
          await studio.refresh(String(body.taskId));
        }
        sendJson(res, 200, { ok: true, tasks: studio.list(100).map(publicTask) });
      } catch (error) {
        sendJson(res, 400, { ok: false, message: error?.message || String(error) });
      }
    },
  }));

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/api/download`,
    async handler(req, res) {
      const denied = reject(ctx, req);
      if (denied) return sendJson(res, denied, { ok: false, message: 'forbidden' });
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, message: 'method not allowed' });
      try {
        const body = await readJsonBody(req);
        const task = await studio.ensureDownload(String(body.taskId || ''));
        sendJson(res, 200, { ok: true, task: publicTask(task) });
      } catch (error) {
        sendJson(res, 400, { ok: false, message: error?.message || String(error) });
      }
    },
  }));

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/api/delete`,
    async handler(req, res) {
      const denied = reject(ctx, req);
      if (denied) return sendJson(res, denied, { ok: false, message: 'forbidden' });
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, message: 'method not allowed' });
      try {
        const body = await readJsonBody(req);
        const removed = await studio.remove(String(body.taskId || ''));
        sendJson(res, 200, { ok: true, removed });
      } catch (error) {
        sendJson(res, 400, { ok: false, message: error?.message || String(error) });
      }
    },
  }));

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: MEDIA_PREFIX,
    async handler(req, res) {
      const denied = reject(ctx, req);
      if (denied) return sendJson(res, denied, { ok: false, message: 'forbidden' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, message: 'method not allowed' });
      try {
        const url = new URL(req.url, 'http://localhost');
        const id = decodeURIComponent(url.pathname.slice(MEDIA_PREFIX.length).replace(/^\//, ''));
        if (!/^[A-Za-z0-9_-]+$/.test(id)) return sendJson(res, 400, { ok: false, message: 'invalid task id' });
        const file = path.join(studio.videosDir, `${id}.mp4`);
        const stat = await fsp.stat(file).catch(() => null);
        if (!stat?.isFile()) return sendJson(res, 404, { ok: false, message: 'video not found' });

        const headers = {
          'Content-Type': 'video/mp4',
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
          'Content-Disposition': url.searchParams.get('download') ? `attachment; filename="${id}.mp4"` : 'inline',
        };
        const range = req.headers.range;
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (match) {
            const start = match[1] ? Number(match[1]) : 0;
            const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
            if (start <= end && start < stat.size) {
              res.writeHead(206, {
                ...headers,
                'Content-Range': `bytes ${start}-${end}/${stat.size}`,
                'Content-Length': end - start + 1,
              });
              if (req.method === 'HEAD') return res.end();
              return createReadStream(file, { start, end }).pipe(res);
            }
          }
        }
        res.writeHead(200, { ...headers, 'Content-Length': stat.size });
        if (req.method === 'HEAD') return res.end();
        createReadStream(file).pipe(res);
      } catch (error) {
        sendJson(res, 500, { ok: false, message: error?.message || String(error) });
      }
    },
  }));
}
