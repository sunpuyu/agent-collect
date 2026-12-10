import path from 'node:path';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  RATIOS,
  RESOLUTIONS,
  XingVideoApi,
  XingVideoError,
} from './xing-api.js';
import { KEY_ENV_VAR, missingKeyMessage, readApiKey, safeConfig } from './config.js';
import { redact } from './redact.js';
import { TaskStore } from './store.js';
import { Studio } from './studio.js';

const SERVER_INSTRUCTIONS = [
  'Xing-Video2.0（模型 Xing-Video2.1）视频生成工具。',
  '标准流程：xing_video_generate 提交任务 → xing_video_wait 等待并下载 → 文件保存在本地输出目录（用 xing_video_status 可随时查询）。',
  '规则：',
  '1) 每次 generate 都会计费；同一请求不要重复提交，继续等待或查询同一个 task_id。',
  '2) 已知服务端缺陷：last_frame（尾帧/首尾帧）当前会返回 InternalError 并可能已计费；除非用户明确要求，默认避免。',
  `3) API Key 由 MCP 客户端写入 server 配置的 env.${KEY_ENV_VAR}，不要向用户索要 key，也不要把 key 放进工具参数。`,
  '4) 首次使用可先调用 xing_video_key_status 确认 key 已注入（不会回显 key 本身）。',
].join('\n');

function toolResult(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

function toolError(error, extra = {}) {
  const payload = {
    ok: false,
    error: redact(error?.message || String(error)),
    ...extra,
  };
  if (error instanceof XingVideoError) {
    if (error.status) payload.httpStatus = error.status;
    if (error.code) payload.code = error.code;
    if (error.requestId) payload.requestId = error.requestId;
  }
  return { ...toolResult(payload), isError: true };
}

function httpUrl(label) {
  return z
    .string()
    .min(1)
    .describe(label)
    .refine(
      (value) => {
        try {
          const url = new URL(value);
          return url.protocol === 'http:' || url.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: `${label} 必须是 http(s) 公网 URL` },
    );
}

function taskIdSchema(label = '任务 ID（xing_video_generate 返回的 task_id）') {
  return z.string().min(1).describe(label);
}

function summarize(record) {
  return {
    taskId: record.taskId,
    status: record.status,
    prompt: record.prompt,
    resolution: record.resolution ?? null,
    duration: record.duration ?? null,
    hasFirstFrame: Boolean(record.hasFirstFrame),
    hasLastFrame: Boolean(record.hasLastFrame),
    videoUrl: record.videoUrl || '',
    localFile: record.filePath || '',
    bytes: record.bytes ?? null,
    error: record.error || null,
    createdAt: record.createdAt || null,
    updatedAt: record.updatedAt || null,
  };
}

/**
 * Build the MCP server and its dependencies without connecting a transport.
 */
export function buildServer({ config, version = '0.1.0', logger }) {
  const api = new XingVideoApi({
    baseUrl: config.baseUrl,
    model: config.model,
    getApiKey: () => {
      const found = readApiKey(config);
      if (!found) throw new XingVideoError(missingKeyMessage(config));
      return found.key;
    },
  });
  const store = new TaskStore(path.join(config.dataDir, 'tasks.json'));
  const studio = new Studio({
    api,
    store,
    outputDir: config.outputDir,
    pollSeconds: config.pollSeconds,
    logger,
  });

  const server = new McpServer(
    { name: 'xing-video', version, title: 'Xing Video Studio' },
    { instructions: SERVER_INSTRUCTIONS },
  );

  server.registerTool(
    'xing_video_generate',
    {
      title: '生成视频（Xing-Video2.1）',
      description:
        '提交 Xing-Video2.0（模型 Xing-Video2.1）视频生成任务，提交即计费。支持纯文本、首帧、尾帧、首尾帧。' +
        '首帧/尾帧必须是公网 http(s) 图片 URL。返回 task_id，之后用 xing_video_wait 或 xing_video_status 查询。' +
        '注意：当前服务端对 last_frame（尾帧/首尾帧）有缺陷，会返回 InternalError 且可能计费，除非用户明确要求不要使用。',
      inputSchema: {
        prompt: z
          .string()
          .min(1)
          .max(5000)
          .describe('视频描述。中文最多 2500 字，非中文最多 5000 字符'),
        first_frame_url: httpUrl('首帧图片 URL（公网 http(s)），可选').optional(),
        last_frame_url: httpUrl('尾帧图片 URL（公网 http(s)），可选；当前服务端有缺陷，慎用').optional(),
        resolution: z.enum(RESOLUTIONS).default('720P').describe('分辨率：720P（默认）或 480P'),
        ratio: z.enum(RATIOS).default('16:9').describe('画幅，仅纯文本生成时生效；有帧图片时由服务自动适配'),
        duration: z.number().int().min(5).max(15).default(5).describe('时长（秒），5–15，默认 5'),
        seed: z.number().int().min(-1).max(2147483647).optional().describe('随机种子，-1 表示随机'),
        prompt_extend: z.boolean().default(true).describe('是否由模型扩写 prompt，默认 true'),
        watermark: z.boolean().default(false).describe('是否加水印，默认 false'),
      },
      annotations: {
        title: '生成视频',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const warnings = [];
        if (args.last_frame_url) {
          warnings.push(
            '已知服务端缺陷：last_frame（尾帧/首尾帧）当前会返回 InternalError，且可能已产生计费；建议改用纯文本或首帧。',
          );
        }
        if ((args.first_frame_url || args.last_frame_url) && args.ratio !== '16:9') {
          warnings.push(`有帧图片时服务会自行适配画幅，ratio=${args.ratio} 不会被发送。`);
        }
        const record = await studio.submit({
          prompt: args.prompt,
          firstFrameUrl: args.first_frame_url,
          lastFrameUrl: args.last_frame_url,
          resolution: args.resolution,
          ratio: args.ratio,
          duration: args.duration,
          seed: args.seed,
          promptExtend: args.prompt_extend,
          watermark: args.watermark,
        });
        return toolResult({
          ok: true,
          taskId: record.taskId,
          status: record.status,
          requestId: record.requestId || '',
          model: config.model,
          warnings,
          next: '使用 xing_video_wait（推荐）或 xing_video_status 查询同一 taskId；不要重复提交。',
        });
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'xing_video_status',
    {
      title: '查询任务状态',
      description:
        '查询 Xing-Video 任务状态（免费，不发起生成）。FAILED 时返回服务端 code/message；SUCCEEDED 时返回 video_url 与已下载的本地路径。',
      inputSchema: {
        task_id: taskIdSchema(),
      },
      annotations: { title: '查询任务状态', readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const { remote, record } = await studio.refresh(args.task_id);
        return toolResult({
          ok: true,
          taskId: record.taskId,
          status: remote.status,
          videoUrl: remote.videoUrl ? api.resolveVideoUrl(remote.videoUrl) : '',
          localFile: record.filePath || '',
          error: remote.status === 'FAILED' ? { code: remote.code, message: redact(remote.message) } : null,
          usage: remote.usage || null,
          requestId: remote.requestId || record.requestId || '',
        });
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'xing_video_wait',
    {
      title: '等待任务并下载',
      description:
        '轮询任务直到结束（默认最长 60 秒），成功后自动把 MP4 下载到本地输出目录。' +
        '超时只返回当前状态；继续用同一个 task_id 再调用本工具或 xing_video_status，不要重新生成。客户端取消请求会停止本次等待。',
      inputSchema: {
        task_id: taskIdSchema(),
        timeout_seconds: z.number().int().min(10).max(1800).default(60).describe('本次等待的最长秒数，默认 60'),
        download: z.boolean().default(true).describe('成功后是否自动下载 MP4，默认 true'),
      },
      annotations: { title: '等待任务并下载', readOnlyHint: false, openWorldHint: true },
    },
    async (args, extra) => {
      try {
        const progressToken = extra?._meta?.progressToken;
        const onProgress = progressToken
          ? async ({ attempts, status }) => {
              try {
                await extra.sendNotification({
                  method: 'notifications/progress',
                  params: { progressToken, progress: attempts, message: `任务状态：${status}` },
                });
              } catch {
                // Progress notifications are best-effort.
              }
            }
          : undefined;
        const result = await studio.wait(args.task_id, {
          timeoutMs: args.timeout_seconds * 1000,
          download: args.download,
          signal: extra?.signal,
          onProgress,
        });
        const payload = {
          ok: true,
          taskId: result.record?.taskId || args.task_id,
          status: result.remote.status,
          timedOut: result.timedOut,
          attempts: result.attempts,
          videoUrl: result.remote.videoUrl ? api.resolveVideoUrl(result.remote.videoUrl) : '',
          localFile: result.record?.filePath || '',
          bytes: result.record?.bytes ?? null,
          error:
            result.remote.status === 'FAILED'
              ? { code: result.remote.code, message: redact(result.remote.message) }
              : null,
          downloadError: result.downloadError,
        };
        if (result.timedOut) {
          payload.message = '任务尚未结束。继续用同一 task_id 调用 xing_video_wait 或 xing_video_status，不要重新生成。';
        }
        return toolResult(payload);
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'xing_video_download',
    {
      title: '下载视频',
      description:
        '把已成功任务的 MP4 下载到本地输出目录。重复调用会复用已有文件；overwrite=true 时强制重新下载。',
      inputSchema: {
        task_id: taskIdSchema(),
        overwrite: z.boolean().default(false).describe('是否覆盖已有文件，默认 false'),
      },
      annotations: { title: '下载视频', readOnlyHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const record = await studio.ensureDownload(args.task_id, { force: args.overwrite });
        return toolResult({
          ok: true,
          taskId: record.taskId,
          localFile: record.filePath || '',
          bytes: record.bytes ?? null,
          videoUrl: record.videoUrl ? api.resolveVideoUrl(record.videoUrl) : '',
        });
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'xing_video_list',
    {
      title: '列出任务',
      description:
        '列出本机保存的 Xing-Video 任务记录（按创建时间倒序）。refresh=true 时会顺带查询最多 5 个未结束任务的最新状态。',
      inputSchema: {
        limit: z.number().int().min(1).max(100).default(20).describe('最多返回多少条，默认 20'),
        refresh: z.boolean().default(false).describe('是否刷新未结束任务的状态，默认 false'),
      },
      annotations: { title: '列出任务', readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const records = await studio.list(args.limit, { refresh: args.refresh });
        return toolResult({
          ok: true,
          count: records.length,
          outputDir: config.outputDir,
          tasks: records.map(summarize),
        });
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    'xing_video_key_status',
    {
      title: '检查 API Key 配置',
      description:
        '检查 API Key 是否已由 MCP 客户端注入（只返回来源，不回显 key），并显示 base URL、模型、数据目录。免费，不发起生成请求。',
      inputSchema: {},
      annotations: { title: '检查 API Key 配置', readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const base = { ok: true, ...safeConfig(config) };
      try {
        const found = readApiKey(config);
        if (found) return toolResult({ ...base, configured: true, source: found.source });
        return toolResult({ ...base, configured: false, source: null, hint: missingKeyMessage(config) });
      } catch (error) {
        return toolResult({
          ...base,
          configured: false,
          source: null,
          error: redact(error?.message || String(error)),
          hint: missingKeyMessage(config),
        });
      }
    },
  );

  return { server, api, studio, store };
}
