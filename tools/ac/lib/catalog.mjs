/**
 * 清单加载、校验、变量替换。
 *
 * 变量约定：
 *   ${repo}          本仓库绝对路径（正斜杠）
 *   ${env:NAME}      安装时从进程环境或 ~/.agent-collect/.env 取
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { catalogDir, repoRoot, envPath, dshProfileDir } from './paths.mjs';

export const KINDS = ['skill', 'mcp', 'plugin', 'prompt'];
export const MANAGERS = ['cc-switch', 'agent-collect', 'manual'];

let envCache = null;

export function loadDotEnv() {
  if (envCache) return envCache;
  envCache = {};
  try {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let value = m[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (value) envCache[m[1]] = value;
    }
  } catch {
    /* 没有 .env 就用进程环境 */
  }
  return envCache;
}

const envSource = new Map();

export function envSourceOf(name) {
  return envSource.get(name) || null;
}

/**
 * 取值顺序：系统环境变量 → ~/.agent-collect/.env → 本机已有客户端配置。
 * 最后一档是为了「换机/迁移」时不用手抄一遍 key；只读已有配置里的同名变量。
 */
export function lookupEnv(name) {
  const fromProcess = process.env[name];
  if (fromProcess && fromProcess.trim()) {
    envSource.set(name, '系统环境变量');
    return fromProcess.trim();
  }
  const fromDot = loadDotEnv()[name];
  if (fromDot) {
    envSource.set(name, '~/.agent-collect/.env');
    return fromDot;
  }
  const fromConfig = readEnvFromClientConfigs(name);
  if (fromConfig) {
    envSource.set(name, '本机已有客户端配置');
    return fromConfig;
  }
  return null;
}

function readEnvFromClientConfigs(name) {
  const files = [
    path.join(os.homedir(), '.claude.json'),
    path.join(os.homedir(), '.codex', 'config.toml'),
    path.join(os.homedir(), '.config', 'opencode', 'opencode.json'),
    path.join(dshProfileDir(), 'cordis.patch.yml'),
  ];
  const re = new RegExp(`["']?${name}["']?\\s*[:=]\\s*["']?([A-Za-z0-9_\\-.]{8,})`);
  for (const file of files) {
    try {
      const hit = fs.readFileSync(file, 'utf8').match(re);
      if (hit) return hit[1];
    } catch {
      /* 文件不存在 */
    }
  }
  return null;
}

export function loadCatalog(dir = catalogDir) {
  if (!fs.existsSync(dir)) return [];
  const entries = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json') || file.startsWith('_')) continue;
    const full = path.join(dir, file);
    let entry;
    try {
      entry = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (err) {
      throw new Error(`清单解析失败：${file} — ${err.message}`);
    }
    entry.__file = full;
    entry.__fileBase = file;
    entries.push(entry);
  }
  return entries.sort((a, b) =>
    a.kind === b.kind ? a.id.localeCompare(b.id) : a.kind.localeCompare(b.kind),
  );
}

export function validateCatalog(entries) {
  const problems = [];
  const seen = new Set();
  for (const e of entries) {
    const where = e.__fileBase;
    if (!e.id) problems.push(`${where}: 缺少 id`);
    else if (seen.has(e.id)) problems.push(`${where}: id 重复（${e.id}）`);
    else seen.add(e.id);
    if (e.id && !/^[a-z0-9][a-z0-9-]*$/.test(e.id)) {
      problems.push(`${where}: id 只能用小写字母、数字、连字符`);
    }
    for (const key of ['kind', 'name', 'summary', 'managed_by', 'install']) {
      if (!e[key]) problems.push(`${where}: 缺少 ${key}`);
    }
    if (e.kind && !KINDS.includes(e.kind)) problems.push(`${where}: 未知 kind ${e.kind}`);
    if (e.managed_by && !MANAGERS.includes(e.managed_by)) {
      problems.push(`${where}: 未知 managed_by ${e.managed_by}`);
    }
    if (!e.summary || /TODO|待补/.test(e.summary)) {
      problems.push(`${where}: summary 必须写中文说明，不能留 TODO`);
    }
    if (e.kind === 'mcp' && !e.server) problems.push(`${where}: kind=mcp 必须有 server`);
    if (e.kind === 'plugin' && !e.host) problems.push(`${where}: kind=plugin 必须有 host`);

    // 来源三选一：GitHub / 自研 / 网站
    const sources = [e.upstream, e.local, e.web].filter(Boolean);
    if (e.kind !== 'prompt' && sources.length === 0) {
      problems.push(`${where}: 必须至少有 upstream（GitHub）、local（自研）或 web（网站）之一`);
    }
    if (sources.length > 1) {
      problems.push(`${where}: upstream / local / web 只能选一个，别混着写`);
    }
    if (e.web && !e.web.url) problems.push(`${where}: web.url 必填`);
    if (e.web && e.managed_by !== 'manual') {
      problems.push(`${where}: 网站来源装不了，managed_by 应为 manual（步骤写在 install.manual）`);
    }
    if (e.web && !(e.install?.manual || []).length) {
      problems.push(`${where}: 网站来源必须把安装步骤写进 install.manual`);
    }
    if (e.managed_by === 'agent-collect' && e.kind === 'plugin' && !e.install?.dsh) {
      problems.push(`${where}: managed_by=agent-collect 的插件需要 install.dsh`);
    }
    // 密钥扫描：清单里不该出现看起来像密钥的字符串
    const flat = JSON.stringify(e);
    for (const pattern of [/sk-[A-Za-z0-9]{16,}/, /ghp_[A-Za-z0-9]{20,}/, /AKIA[0-9A-Z]{16}/]) {
      if (pattern.test(flat)) problems.push(`${where}: 疑似密钥（${pattern}），请改用 \${env:NAME}`);
    }
  }
  return problems;
}

/** 替换 ${repo} 和 ${env:NAME}；缺变量时抛错，由调用方汇总。 */
export function resolveVars(value, missing = []) {
  if (typeof value === 'string') {
    return value
      .replace(/\$\{repo\}/g, repoRoot.replace(/\\/g, '/'))
      .replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name) => {
        const v = lookupEnv(name);
        if (v == null) {
          if (!missing.includes(name)) missing.push(name);
          return '';
        }
        return v;
      });
  }
  if (Array.isArray(value)) return value.map((v) => resolveVars(v, missing));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveVars(v, missing);
    return out;
  }
  return value;
}

export function selectEntries(entries, args) {
  const all = args.flags ? args.flags.all : args.all;
  const ids = args.ids || [];
  if (all) return entries;
  if (!ids.length) return [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  const out = [];
  for (const id of ids) {
    const hit = byId.get(id);
    if (!hit) throw new Error(`找不到条目：${id}（用 ac list 看全部 id）`);
    out.push(hit);
  }
  return out;
}
