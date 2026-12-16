/**
 * magpie 集成：用 magpie 自己的 CLI / Library 机制安装 MCP 与 Skill。
 *
 * 与 cc-switch 时代的关键差异（已按本机 magpie v0.1.6631 + 官方 docs/library 核实）：
 *   - MCP 有命令行：magpie library mcp add <name> [agents=a,b…] [env=K=V…] -- <command> <args…>
 *     URL 型：magpie library mcp add <name> <url> [agents=…] [header=K=V…]
 *   - Skill 没有 CLI add，只能在 GUI「Library › Skills」从 GitHub / git / 本地文件夹 / 市场添加，
 *     所以 ac 对 skill 只输出 GUI 步骤 + 待装清单，不代写。
 *   - magpie 没有 MCP/Skill 深链（magpie://import 只用于 provider），不再生成 deeplinks。
 *   - 密钥安全（AGENTS.md 规则 8）：ac 绝不把真实 key 放进命令参数或打印。
 *     catalog 里的 ${env:NAME} 转成 magpie 的 ${NAME} 引用透传，由 magpie 写进各 agent 配置、
 *     agent 运行时从自己的环境解析。因此 key 需要存在于 agent 的运行环境（系统环境变量）。
 *
 * library.json 结构（~/.config/magpie/library.json）：
 *   { instructions, mcp: [{name,transport,command?,args?,env?,url?,agents,…}], skills, applied:{<agent>:…}, pluginsOffered }
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  outDir,
  home,
  repoRoot,
  findMagpie,
  magpieConfigDir,
  magpieLibraryPath,
  magpieVersion,
} from './paths.mjs';

/** 只解析 ${repo}（本机路径，非密钥）；${env:NAME} 保留给 toMagpieRef 转成引用。 */
function resolveRepo(value) {
  const repo = repoRoot.replace(/\\/g, '/');
  if (typeof value === 'string') return value.replace(/\$\{repo\}/g, repo);
  if (Array.isArray(value)) return value.map(resolveRepo);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveRepo(v)]));
  }
  return value;
}

/** ac 的 ${env:NAME} → magpie 的 ${NAME} 引用（透传，不取值）。其它字符串原样。 */
function toMagpieRef(value) {
  if (typeof value !== 'string') return value;
  return value.replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, '${$1}');
}

/** 收集 server 里用到的 ${env:NAME} 变量名（用于提醒，不取值）。 */
export function serverEnvVars(entry) {
  const names = [];
  const flat = JSON.stringify(entry.server || {});
  for (const m of flat.matchAll(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/**
 * 把 entry.server 变成 magpie 认的 spec：
 *   - ${repo} 解析成本机绝对路径；
 *   - env / header 里的 ${env:NAME} 转成 ${NAME} 引用（密钥不进命令参数）。
 * 返回 { name, transport, command?, args?, url?, env?, headers? }。
 */
export function magpieServerSpec(entry) {
  const s = resolveRepo(entry.server || {});
  const transport = s.type || 'stdio';
  const spec = { name: s.name, transport };
  if (s.url) {
    spec.url = toMagpieRef(s.url);
    if (s.headers && Object.keys(s.headers).length) {
      spec.headers = Object.fromEntries(
        Object.entries(s.headers).map(([k, v]) => [k, toMagpieRef(v)]),
      );
    }
  } else {
    spec.command = s.command;
    spec.args = s.args || [];
    if (s.env && Object.keys(s.env).length) {
      spec.env = Object.fromEntries(
        Object.entries(s.env).map(([k, v]) => [k, toMagpieRef(v)]),
      );
    }
  }
  return spec;
}

/** magpie library mcp add 的参数数组（不含二进制本身）。密钥以 ${NAME} 引用出现，安全。 */
export function mcpAddArgv(spec, agents) {
  const argv = ['library', 'mcp', 'add', spec.name];
  if (agents && agents.length) argv.push(`agents=${agents.join(',')}`);
  if (spec.transport === 'stdio') {
    for (const [k, v] of Object.entries(spec.env || {})) argv.push(`env=${k}=${v}`);
    argv.push('--', spec.command, ...(spec.args || []));
  } else {
    argv.push(spec.url);
    for (const [k, v] of Object.entries(spec.headers || {})) argv.push(`header=${k}=${v}`);
  }
  return argv;
}

/** 给人看的命令字符串（plan 干跑打印用）。 */
export function mcpAddCommandString(spec, agents) {
  return `magpie ${mcpAddArgv(spec, agents).map(shellQuote).join(' ')}`;
}

function shellQuote(s) {
  return /[\s"'${}]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

/** 真正调用 magpie CLI 安装 MCP。只回状态，不回显可能含配置的输出。 */
export function runMagpieMcpAdd(spec, agents) {
  const bin = findMagpie();
  if (!bin) return { ok: false, error: '没找到 magpie 命令（确认已安装并在 PATH 上）' };
  const res = spawnSync(bin, mcpAddArgv(spec, agents), {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (res.error) return { ok: false, error: res.error.message };
  if (res.status !== 0) {
    const tail = String(res.stderr || res.stdout || '').trim().split('\n').slice(-3).join(' ');
    return { ok: false, error: `magpie 退出码 ${res.status}${tail ? `：${tail}` : ''}` };
  }
  return { ok: true };
}

/** Skill 没有 CLI add，输出 GUI 步骤。 */
export function skillGuiSteps(entry) {
  const mg = entry.install?.magpie || {};
  const repo = mg.repo || entry.upstream?.repo;
  const directory = mg.directory || entry.upstream?.path || '';
  const branch = mg.branch || entry.upstream?.ref || 'main';
  const agents = (entry.apps || []).join(', ');
  const steps = [
    `打开 magpie → Library › Skills → Add from GitHub（或 git / 本地文件夹）`,
    `仓库 ${repo}${directory ? `，子目录 ${directory}` : ''}，分支 ${branch}`,
  ];
  if (entry.skills?.length) steps.push(`要装的 skill：${entry.skills.join('、')}`);
  steps.push(agents ? `勾选目标 agent：${agents}` : '勾选要安装的 agent');
  steps.push('装完重启对应 agent；之后可用 magpie library skill update 检查更新');
  return steps;
}

/** magpie 库页 GUI 管理的插件（如 billion-context）：无 CLI，输出 GUI 步骤。 */
export function magpiePluginSteps(entry) {
  const resource = entry.install?.magpie?.resource || entry.id;
  const agents = (entry.apps || []).join(', ');
  if (resource === 'billion-context') {
    return [
      '打开 magpie → Library › billion-context 标签页',
      agents ? `为目标 agent 开启：${agents}` : '为目标 agent 开启',
      '先在 Agents 页给该 agent 选一个 magpie 模型，开启后重启 agent',
      'magpie 会代跑 billion-context 安装器并把 provider 指向 bili 路由；关闭时还原',
    ];
  }
  return [
    `打开 magpie → Library，找到 ${resource} 对应标签页`,
    agents ? `勾选目标 agent：${agents}` : '勾选目标 agent',
    '重启对应 agent 生效',
  ];
}

/** 探测客户端配置里是否已有同名 MCP（提醒 ac 会经 magpie 更新它）。 */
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

export function magpieStatus() {
  const bin = findMagpie();
  return {
    installed: Boolean(bin),
    bin,
    configDir: magpieConfigDir(),
    libraryPath: magpieLibraryPath(),
    version: magpieVersion(),
  };
}

/** 读 magpie library.json（失败返回 null）。只取结构，不外泄 env 值。 */
export function readLibrary() {
  try {
    return JSON.parse(fs.readFileSync(magpieLibraryPath(), 'utf8'));
  } catch {
    return null;
  }
}

export function libraryMcpNames() {
  const lib = readLibrary();
  if (!lib || !Array.isArray(lib.mcp)) return [];
  return lib.mcp.map((s) => s.name).filter(Boolean);
}

export function librarySkillNames() {
  const lib = readLibrary();
  if (!lib) return [];
  const sk = lib.skills;
  if (Array.isArray(sk)) return sk.map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean);
  if (sk && typeof sk === 'object') return Object.keys(sk);
  return [];
}

/**
 * 把本次要装的东西落成文件，方便手动粘贴 / 照着 GUI 步骤装。返回写出的路径。
 * 不再生成深链（magpie 无 MCP/Skill 深链）。mcp-servers.json 里 env 是 ${NAME} 引用，不含真实密钥。
 */
export function writeArtifacts({ servers, apps, skillRepos, manual }) {
  fs.mkdirSync(outDir, { recursive: true });
  const written = [];

  if (servers && Object.keys(servers).length) {
    const file = path.join(outDir, 'mcp-servers.json');
    fs.writeFileSync(file, JSON.stringify({ mcpServers: servers }, null, 2), 'utf8');
    written.push(file);
  }

  if (skillRepos && skillRepos.length) {
    const file = path.join(outDir, 'skills.md');
    const lines = [
      '# 待安装的 Skill（magpie）',
      '',
      'magpie 的 Skill 只能在 GUI 添加：Library › Skills → Add from GitHub / git / 本地文件夹 / 市场。',
      '加完勾选目标 agent，重启 agent 生效。',
      '',
    ];
    for (const s of skillRepos) {
      lines.push(`- 仓库 \`${s.repo}\`${s.directory ? `（子目录 \`${s.directory}\`）` : ''}，分支 ${s.branch || 'main'}`);
      if (s.skills?.length) lines.push(`  - 要装：${s.skills.map((x) => `\`${x}\``).join('、')}`);
      if (s.agents) lines.push(`  - 勾选 agent：${s.agents}`);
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

  return written;
}
