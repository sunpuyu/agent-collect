import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_BASE_URL, DEFAULT_MODEL } from './xing-api.js';

/** Primary key env var; written by the MCP client into the server config. */
export const KEY_ENV_VAR = 'XING_VIDEO_API_KEY';
/** Friendly alias accepted for people who call the platform TeleAI. */
export const KEY_ENV_ALIAS = 'TELEAI_API_KEY';
export const KEY_ENV_VARS = [KEY_ENV_VAR, KEY_ENV_ALIAS];

const KEY_FILE_ENV = 'XING_VIDEO_KEY_FILE';

function parseKeyFileArg(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--key-file') return argv[index + 1] || '';
    if (arg.startsWith('--key-file=')) return arg.slice('--key-file='.length);
  }
  return '';
}

function clampNumber(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Resolve runtime configuration once at process start. The key itself is read
 * lazily on every request so a key file update is picked up without a restart.
 */
export function loadConfig({ argv = process.argv.slice(2), env = process.env } = {}) {
  const dataDir = path.resolve(env.XING_VIDEO_DATA_DIR || path.join(os.homedir(), '.xing-video-mcp'));
  const outputDir = path.resolve(env.XING_VIDEO_OUTPUT_DIR || path.join(dataDir, 'videos'));
  const rawKeyFile = parseKeyFileArg(argv) || env[KEY_FILE_ENV] || '';
  const keyFile = rawKeyFile ? path.resolve(rawKeyFile) : '';
  return {
    env,
    baseUrl: (env.XING_VIDEO_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    model: env.XING_VIDEO_MODEL || DEFAULT_MODEL,
    dataDir,
    outputDir,
    keyFile: keyFile || '',
    pollSeconds: clampNumber(env.XING_VIDEO_POLL_SECONDS, 5, 2, 60),
  };
}

/**
 * @returns {{key: string, source: string} | null}
 */
export function readApiKey(config) {
  for (const name of KEY_ENV_VARS) {
    const value = String(config.env?.[name] || '').trim();
    if (value) return { key: value, source: `env:${name}` };
  }
  if (config.keyFile) {
    let raw;
    try {
      raw = fs.readFileSync(config.keyFile, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error(`读取 key 文件失败：${config.keyFile}（${error.code || 'unknown'}）`);
    }
    const key = raw.trim().replace(/^["']|["']$/g, '');
    if (key) return { key, source: 'key-file' };
  }
  return null;
}

export function missingKeyMessage(config) {
  const lines = [
    '未配置 Xing-Video API Key，未发起任何请求。',
    `请在 MCP 客户端配置的 server 条目中加入 env.${KEY_ENV_VAR}，例如：`,
    `  "env": { "${KEY_ENV_VAR}": "sk-..." }`,
    `也可以启动时传 --key-file <path>（或设置 ${KEY_ENV_ALIAS} / ${KEY_FILE_ENV}）。`,
    'key 只用于请求头 Authorization: Bearer，不会出现在工具参数或日志里。',
  ];
  if (config.keyFile) lines.push(`当前 --key-file 指向：${config.keyFile}（文件不存在或内容为空）`);
  return lines.join('\n');
}

export function safeConfig(config) {
  return {
    baseUrl: config.baseUrl,
    model: config.model,
    dataDir: config.dataDir,
    outputDir: config.outputDir,
    keyFile: config.keyFile || null,
    pollSeconds: config.pollSeconds,
  };
}
