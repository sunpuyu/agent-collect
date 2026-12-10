/**
 * cc-switch 集成：生成深链、导出可粘贴的 JSON / 本地 HTML。
 *
 * 协议（v4.0.52 源码 deeplink/ 已确认）：
 *   ccswitch://v1/import?resource=mcp&apps=claude,codex,dsh&config=<base64url>
 *   ccswitch://v1/import?resource=skill&repo=owner/name&directory=sub/dir&branch=main
 *
 * 注意：同 id 的 MCP 已存在时，cc-switch 只合并应用开关、不覆盖 server 配置。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { outDir, isWindows, findCcSwitch, ccSwitchConfigDir, home } from './paths.mjs';

export function base64url(str) {
  return Buffer.from(str, 'utf8').toString('base64url');
}

/** 把一个 entry 的 server 定义变成 cc-switch 认的 MCP JSON 片段。 */
export function serverSpec(entry, resolved) {
  const base = { type: resolved.type || 'stdio' };
  if (resolved.url) return { ...base, url: resolved.url };
  return {
    ...base,
    command: resolved.command,
    args: resolved.args || [],
    ...(resolved.env && Object.keys(resolved.env).length ? { env: resolved.env } : {}),
  };
}

export function mcpLink(servers, apps) {
  const config = JSON.stringify({ mcpServers: servers });
  const params = new URLSearchParams({
    resource: 'mcp',
    apps: apps.join(','),
    config: base64url(config),
  });
  return `ccswitch://v1/import?${params.toString()}`;
}

export function skillLink({ repo, directory, branch }) {
  const params = new URLSearchParams({ resource: 'skill', repo });
  if (directory) params.set('directory', directory);
  if (branch) params.set('branch', branch);
  return `ccswitch://v1/import?${params.toString()}`;
}

/** 探测客户端配置里是否已经有同名 MCP（用于「配置不会被深链更新」的提醒）。 */
export function findExistingServer(serverName, dshPatchPath) {
  const hits = [];
  const scan = (label, file, pattern) => {
    try {
      const text = fs.readFileSync(file, 'utf8');
      if (pattern.test(text)) hits.push(label);
    } catch {
      /* 文件不存在 */
    }
  };
  scan('Claude', path.join(home, '.claude.json'), new RegExp(`"${escapeRe(serverName)}"\\s*:`));
  scan('Codex', path.join(home, '.codex', 'config.toml'), new RegExp(`\\[mcp_servers\\.${escapeRe(serverName)}\\]`));
  scan('OpenCode', path.join(home, '.config', 'opencode', 'opencode.json'), new RegExp(`"${escapeRe(serverName)}"\\s*:`));
  if (dshPatchPath) scan('DSH', dshPatchPath, new RegExp(`(^|\\s)${escapeRe(serverName)}\\s*:`, 'm'));
  return hits;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function ccSwitchStatus() {
  const exe = findCcSwitch();
  return { installed: Boolean(exe), exe, configDir: ccSwitchConfigDir() };
}

export function openLink(url) {
  if (!isWindows) {
    // macOS / Linux 交给系统默认处理
    spawnSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore' });
    return;
  }
  const escaped = url.replace(/'/g, "''");
  spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath '${escaped}'`],
    { stdio: 'ignore', windowsHide: true },
  );
}

/** 把本次要装的东西落成文件，方便手动粘贴 / 批量点。返回写出的路径。 */
export function writeArtifacts({ servers, apps, skillRepos, manual, links }) {
  fs.mkdirSync(outDir, { recursive: true });
  const written = [];

  if (servers && Object.keys(servers).length) {
    const file = path.join(outDir, 'mcp-servers.json');
    fs.writeFileSync(file, JSON.stringify({ mcpServers: servers }, null, 2), 'utf8');
    written.push(file);
  }

  if (skillRepos && skillRepos.length) {
    const file = path.join(outDir, 'skills.md');
    const lines = ['# 待安装的 Skill', '', '在 cc-switch → Skills → 发现 里勾选，批量安装。', ''];
    for (const s of skillRepos) {
      lines.push(`- 仓库 \`${s.repo}\`${s.directory ? `（目录 \`${s.directory}\`）` : ''}`);
      if (s.skills?.length) lines.push(`  - 要装：${s.skills.map((x) => `\`${x}\``).join('、')}`);
      if (s.preset) lines.push('  - cc-switch 已预置该仓库，直接在「发现」里搜索即可');
    }
    fs.writeFileSync(file, lines.join('\n'), 'utf8');
    written.push(file);
  }

  if (manual && manual.length) {
    const file = path.join(outDir, 'manual.md');
    const lines = ['# 需要手动执行的命令', ''];
    for (const m of manual) {
      lines.push(`## ${m.id} — ${m.name}`, '', '```');
      lines.push(...m.commands, '```', '');
    }
    fs.writeFileSync(file, lines.join('\n'), 'utf8');
    written.push(file);
  }

  if (links && links.length) {
    const txt = path.join(outDir, 'deeplinks.txt');
    fs.writeFileSync(txt, links.join('\n'), 'utf8');
    written.push(txt);

    const html = path.join(outDir, 'deeplinks.html');
    const buttons = links
      .map(
        (l, i) =>
          `<li><a href="${l.replace(/"/g, '&quot;')}">链接 ${i + 1}：${
            l.includes('resource=mcp') ? 'MCP 批量导入' : 'Skill 仓库'
          }</a></li>`,
      )
      .join('\n');
    fs.writeFileSync(
      html,
      `<!doctype html><meta charset="utf-8"><title>agent-collect 一键导入</title>
<style>body{font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif;max-width:640px;margin:40px auto;padding:0 16px}
a{color:#0b6}li{margin:10px 0}</style>
<h1>agent-collect</h1><p>点下面的链接唤起 cc-switch 并确认导入。链接里可能含 API Key，不要分享这个文件。</p><ul>${buttons}</ul>`,
      'utf8',
    );
    written.push(html);
  }

  return written;
}
