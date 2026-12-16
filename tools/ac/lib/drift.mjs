/**
 * key 漂移检查：已装客户端配置里的密钥，和 .env / 系统环境变量是不是同一个。
 *
 * 为什么需要：换 key 的时候只改了 .env，已装配置里还是旧的——MCP 照样能启动，
 * 一调用就 401，而且报错信息里看不出是「key 过期」还是「服务挂了」。
 * 这里只比对是否相同，不读出来、不打印、不比较长度以外的任何信息。
 */
import fs from 'node:fs';
import path from 'node:path';
import { home } from './paths.mjs';

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Codex 的 `~/.codex/config.toml`：`[mcp_servers.<name>.env]` 段的 KEY = "value"。 */
function codexEnv(text, serverName) {
  const out = {};
  let inSection = false;
  for (const line of text.split(/\r?\n/)) {
    const sec = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (sec) {
      inSection = sec[1].trim() === `mcp_servers.${serverName}.env`;
      continue;
    }
    if (!inSection) continue;
    const kv = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*"([^"]*)"\s*$/);
    if (kv) out[kv[1]] = kv[2];
  }
  return out;
}

/** Claude Code 的 `~/.claude.json`：`mcpServers.<name>.env`。 */
function jsonEnv(text, serverName) {
  try {
    const data = JSON.parse(text);
    const env = data?.mcpServers?.[serverName]?.env;
    if (env && typeof env === 'object') {
      return Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === 'string'));
    }
  } catch {
    /* 不是合法 JSON */
  }
  return null;
}

/** 本机各客户端配置里，这个 server 的 env。只认能可靠解析的格式。 */
export function installedEnvs(serverName) {
  const found = [];

  const codexFile = path.join(home, '.codex', 'config.toml');
  const codexText = readText(codexFile);
  if (codexText) {
    const env = codexEnv(codexText, serverName);
    if (Object.keys(env).length) found.push({ label: 'Codex', file: codexFile, env });
  }

  const claudeFile = path.join(home, '.claude.json');
  const claudeText = readText(claudeFile);
  if (claudeText) {
    const env = jsonEnv(claudeText, serverName);
    if (env && Object.keys(env).length) found.push({ label: 'Claude Code', file: claudeFile, env });
  }

  return found;
}

/**
 * 比对清单里所有 `${env:NAME}` 形式的服务端密钥。
 * 返回 [{ id, server, label, file, varName, same, expectedLen, actualLen }]，
 * 值本身不返回。
 */
export function envDrift(entries, lookup) {
  const findings = [];
  for (const e of entries) {
    const serverName = e.server?.name;
    if (!serverName) continue;
    for (const [varName, raw] of Object.entries(e.server.env || {})) {
      const m = String(raw).match(/^\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/);
      if (!m) continue;
      const expected = lookup(m[1]);
      if (!expected) continue;
      for (const loc of installedEnvs(serverName)) {
        const actual = loc.env[varName];
        if (typeof actual !== 'string') continue;
        // magpie 透传后配置里是 ${NAME} 引用而非明文，无法与 .env 比对，跳过
        if (/^\$\{[^}]*\}$/.test(actual)) continue;
        findings.push({
          id: e.id,
          server: serverName,
          label: loc.label,
          file: loc.file,
          varName: m[1],
          same: actual === expected,
          expectedLen: expected.length,
          actualLen: actual.length,
        });
      }
    }
  }
  return findings;
}
