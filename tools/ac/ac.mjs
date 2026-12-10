#!/usr/bin/env node
/**
 * ac — agent-collect 安装器
 *
 * 用法：node tools/ac/ac.mjs <命令> [参数]
 * 命令：list / plan / install / export / doctor / status / readme / add / help
 *
 * 默认干跑：install 不带 --apply 只打印计划。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  loadCatalog,
  validateCatalog,
  selectEntries,
  resolveVars,
  envSourceOf,
  lookupEnv,
} from './lib/catalog.mjs';
import {
  mcpLink,
  skillLink,
  serverSpec,
  findExistingServer,
  ccSwitchStatus,
  openLink,
  writeArtifacts,
} from './lib/ccswitch.mjs';
import {
  applyPluginInstall,
  planPluginInstall,
  dshPlugins,
} from './lib/dsh.mjs';
import { runDoctor } from './lib/doctor.mjs';
import { runVerify } from './lib/verify.mjs';
import { writeReadme } from './lib/readme.mjs';
import { addEntry } from './lib/add.mjs';
import { recordInstall, readState } from './lib/state.mjs';
import { repoRoot, dshProfileDir, dshHome, envPath, outDir } from './lib/paths.mjs';
import { scanOut } from './lib/secrets.mjs';
import { table, ok, warn, bad, info } from './lib/ui.mjs';

const ALIAS = 'node tools/ac/ac.mjs';
const HOOK_MARK = '# agent-collect pre-commit';

function parseArgs(argv) {
  const args = { ids: [], flags: {} };
  const takesValue = new Set(['--kind', '--managed', '--host', '--repo', '--out']);
  let command = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [name, inline] = a.includes('=') ? a.split(/=(.*)/s) : [a, undefined];
      if (takesValue.has(name)) {
        args.flags[name.slice(2)] = inline ?? argv[++i];
      } else {
        args.flags[name.slice(2)] = inline === undefined ? true : inline !== 'false';
      }
      continue;
    }
    if (!command) command = a;
    else args.ids.push(a);
  }
  return { command: command || 'help', args };
}

const flag = (args, name) => Boolean(args.flags[name]);

function loadOrFail() {
  const entries = loadCatalog();
  const problems = validateCatalog(entries);
  return { entries, problems };
}

function printProblems(problems) {
  if (!problems.length) return;
  console.error(bad('清单有问题，先修好再装：'));
  for (const p of problems) console.error(`    - ${p}`);
}

// ---------------------------------------------------------------- list

function cmdList(args) {
  const { entries, problems } = loadOrFail();
  let list = entries;
  if (args.flags.kind) list = list.filter((e) => e.kind === args.flags.kind);
  if (args.flags.managed) list = list.filter((e) => e.managed_by === args.flags.managed);
  const installed = installedMap(entries);
  if (flag(args, 'installed')) list = list.filter((e) => installed.get(e.id)?.installed);

  if (flag(args, 'json')) {
    console.log(
      JSON.stringify(
        list.map((e) => ({
          id: e.id,
          kind: e.kind,
          host: e.host,
          name: e.name,
          summary: e.summary,
          managed_by: e.managed_by,
          upstream: e.upstream?.repo || null,
          installed: installed.get(e.id)?.installed || false,
        })),
        null,
        2,
      ),
    );
  } else {
    const rows = list.map((e) => [
      e.id,
      e.kind === 'plugin' ? `${e.kind}/${e.host}` : e.kind,
      e.managed_by,
      installed.get(e.id)?.installed ? '已装' : '未装',
      e.summary,
    ]);
    console.log(table(['id', '类型', '谁管', '本机', '说明'], rows));
    console.log(`\n共 ${list.length} 条清单，在 ${path.join(repoRoot, 'catalog')}`);
  }
  if (problems.length) {
    console.error('');
    printProblems(problems);
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------- plan / install

function buildPlan(entries) {
  const plan = {
    mcp: [],
    skills: [],
    dsh: [],
    manual: [],
    missingEnv: [],
    envUsed: [],
    warnings: [],
  };

  for (const e of entries) {
    if (e.managed_by === 'manual') {
      plan.manual.push({ entry: e, commands: e.install?.manual || [] });
      continue;
    }

    if (e.managed_by === 'agent-collect') {
      if (e.kind === 'plugin' && e.host === 'dsh') {
        try {
          plan.dsh.push({ entry: e, preview: planPluginInstall(e) });
        } catch (err) {
          plan.warnings.push(`${e.id}: ${err.message}`);
        }
      } else {
        plan.warnings.push(`${e.id}: agent-collect 暂只支持 DSH 插件`);
      }
      continue;
    }

    if (e.kind === 'mcp') {
      for (const m of JSON.stringify(e.server).matchAll(/\$\{env:([A-Za-z0-9_]+)\}/g)) {
        if (!plan.envUsed.includes(m[1])) plan.envUsed.push(m[1]);
      }
      const missing = [];
      const resolved = resolveVars(e.server, missing);
      for (const name of missing) if (!plan.missingEnv.includes(name)) plan.missingEnv.push(name);
      const server = serverSpec(e, resolved);
      const existing = findExistingServer(resolved.name, path.join(dshProfileDir(), 'cordis.patch.yml'));
      if (existing.length) {
        plan.warnings.push(
          `${e.id}: 客户端里已有同名 MCP（${existing.join(' / ')}），cc-switch 只会合并开关、不会更新路径。要换配置请先在 cc-switch 里删掉重建。`,
        );
      }
      plan.mcp.push({ entry: e, name: resolved.name, server, apps: e.apps || [], missing });
      continue;
    }

    if (e.kind === 'skill') {
      const cs = e.install?.cc_switch || {};
      plan.skills.push({
        entry: e,
        repo: cs.repo || e.upstream?.repo,
        directory: cs.directory || e.upstream?.path || '',
        branch: cs.branch || e.upstream?.ref || 'main',
        preset: Boolean(cs.preset),
        skills: e.skills || (e.upstream?.path ? [path.basename(e.upstream.path)] : []),
      });
      continue;
    }

    plan.warnings.push(`${e.id}: 不认识 kind=${e.kind}`);
  }

  return plan;
}

function planLines(plan) {
  const lines = [];
  for (const m of plan.mcp) {
    lines.push(`[cc-switch] ${m.entry.id.padEnd(24)} MCP → ${m.apps.join(', ')}`);
  }
  for (const s of plan.skills) {
    const what = s.skills.length ? s.skills.join('、') : '（仓库内全部）';
    lines.push(`[cc-switch] ${s.entry.id.padEnd(24)} 仓库 ${s.repo} → 装 ${what}`);
  }
  for (const d of plan.dsh) {
    const changes = d.preview.changes.length ? d.preview.changes.join('；') : '已是目标状态，无需改动';
    lines.push(`[ac]        ${d.entry.id.padEnd(24)} DSH 插件 → ${changes}`);
  }
  for (const m of plan.manual) {
    lines.push(`[手动]      ${m.entry.id.padEnd(24)} ${m.commands.length} 条命令`);
  }
  return lines;
}

function collectLinks(plan) {
  const links = [];
  if (plan.mcp.length) {
    const servers = {};
    for (const m of plan.mcp) servers[m.name] = m.server;
    const apps = [...new Set(plan.mcp.flatMap((m) => m.apps))];
    links.push(mcpLink(servers, apps.length ? apps : ['claude', 'codex']));
  }
  const byRepo = new Map();
  for (const s of plan.skills) {
    if (s.preset) continue;
    const key = `${s.repo}|${s.directory}|${s.branch}`;
    if (!byRepo.has(key)) byRepo.set(key, skillLink(s));
  }
  links.push(...byRepo.values());
  return links;
}

function printPlan(plan) {
  if (plan.missingEnv.length) {
    console.error(bad(`缺少环境变量：${plan.missingEnv.join('、')}`));
    console.error('    写进 ~/.agent-collect/.env 或设成系统环境变量，再重跑。');
  }
  for (const w of plan.warnings) console.log(warn(w));
  const lines = planLines(plan);
  if (!lines.length) {
    console.log('没有可安装的条目。');
    return;
  }
  console.log('将处理以下条目：\n');
  for (const l of lines) console.log('  ' + l);
}

/** 深链文件里是 base64 的完整 server 配置（含密钥），唤起成功就没必要留着。 */
function cleanupDeepLinks() {
  let removed = 0;
  for (const name of ['deeplinks.txt', 'deeplinks.html']) {
    try {
      fs.unlinkSync(path.join(outDir, name));
      removed++;
    } catch {
      /* 本来就没有 */
    }
  }
  return removed;
}

/** out/ 里的副本是安装产物，提醒但不阻断。 */
function warnOutSecrets() {
  const hits = scanOut();
  if (!hits.length) return;
  const files = [...new Set(hits.map((h) => path.basename(h.file)))].join('、');
  console.log(warn(`~/.agent-collect/out 里有 ${hits.length} 处明文密钥（${files}），粘贴/用完就删`));
}

function cmdPlan(args) {
  const { entries, problems } = loadOrFail();
  if (problems.length) {
    printProblems(problems);
    process.exitCode = 1;
    return;
  }
  const selected = selectEntries(entries, args);
  if (!selected.length) {
    console.error('没指定条目。用 ac plan --all，或 ac plan <id>...');
    process.exitCode = 1;
    return;
  }
  const plan = buildPlan(selected);
  printPlan(plan);
  if (flag(args, 'json')) console.log(JSON.stringify(plan, null, 2));
  if (plan.missingEnv.length) process.exitCode = 1;
}

function cmdInstall(args) {
  const { entries, problems } = loadOrFail();
  if (problems.length) {
    printProblems(problems);
    process.exitCode = 1;
    return;
  }
  const selected = selectEntries(entries, args);
  if (!selected.length) {
    console.error('没指定条目。用 ac install --all，或 ac install <id>...');
    process.exitCode = 1;
    return;
  }
  const plan = buildPlan(selected);
  printPlan(plan);
  for (const name of plan.envUsed) {
    const src = envSourceOf(name);
    if (src && src !== '系统环境变量') console.log(info(`${name} 取自${src}`));
  }

  if (!flag(args, 'apply')) {
    console.log(`\n这是干跑。确认无误后加 --apply 执行（会写 DSH profile、生成导入文件并唤起 cc-switch）。`);
    return;
  }
  if (plan.missingEnv.length) {
    console.error(bad('缺少环境变量，已中止，什么都没改。'));
    process.exitCode = 1;
    return;
  }

  // 1) cc-switch 托管的：先把导入文件落盘，再决定是否唤起
  const links = collectLinks(plan);
  const servers = {};
  for (const m of plan.mcp) servers[m.name] = m.server;
  const skillRepos = plan.skills.map((s) => ({
    repo: s.repo,
    directory: s.directory,
    branch: s.branch,
    skills: s.skills,
    preset: s.preset,
  }));
  const artifacts = writeArtifacts({
    servers,
    apps: [...new Set(plan.mcp.flatMap((m) => m.apps))],
    skillRepos,
    manual: plan.manual.map((m) => ({ id: m.entry.id, name: m.entry.name, commands: m.commands })),
    links,
  });
  if (artifacts.length) {
    console.log(ok(`导入文件已生成：${artifacts.length} 个，在 ~/.agent-collect/out/`));
  }

  // 2) DSH 插件：ac 自己写
  let dshFailed = 0;
  for (const d of plan.dsh) {
    try {
      const res = applyPluginInstall(d.entry, { runDeps: !flag(args, 'no-deps') });
      if (res.status === 'already') {
        console.log(ok(`${d.entry.id}：DSH 里已经是目标状态`));
      } else {
        const what = res.status === 'relinked' ? '已重新链接依赖' : `已写入 ${path.basename(res.file)}`;
        console.log(ok(`${d.entry.id}：${what}${res.pnpm?.code === 0 ? '，pnpm install 完成' : ''}`));
        if (res.pnpm?.skipped) {
          console.log(info(`${d.entry.id}：已跳过依赖安装（--no-deps），稍后在该 profile 目录跑一次 pnpm install`));
        } else if (res.pnpm && res.pnpm.code !== 0) {
          console.log(warn(`${d.entry.id}：pnpm install 退出码 ${res.pnpm.code}，可能需要手动在 profile 目录跑一次`));
          dshFailed++;
        }
      }
      recordInstall(d.entry.id, {
        mode: 'agent-collect',
        repo: repoRoot,
        target: res.profileDir,
        spec: res.spec,
      });
    } catch (err) {
      console.log(bad(`${d.entry.id}：${err.message}`));
      dshFailed++;
    }
  }

  // 3) 唤起 cc-switch（除非 --no-open 或没装）
  const cs = ccSwitchStatus();
  if (plan.mcp.length || plan.skills.length) {
    const shouldOpen = cs.installed && !flag(args, 'no-open');
    if (!cs.installed) {
      console.log(warn('没找到 cc-switch：请手动把 ~/.agent-collect/out/mcp-servers.json 粘进任意客户端'));
      console.log(warn('这两个文件里有明文密钥（mcp-servers.json / deeplinks.*），用完记得删'));
    } else if (!shouldOpen) {
      console.log(info('已跳过唤起（--no-open）。打开 ~/.agent-collect/out/deeplinks.html 可手动点。'));
      console.log(warn('深链文件里是明文密钥的 base64，点完就删掉'));
    } else {
      for (const link of links) openLink(link);
      console.log(ok(`已唤起 cc-switch ${links.length} 次，请逐个确认导入`));
      const removed = cleanupDeepLinks();
      if (removed) console.log(info(`已删除 ${removed} 个含密钥的深链文件（out/deeplinks.txt / .html）`));
      if (plan.mcp.length) {
        console.log(info('MCP 导入后检查 DSH 列是否已打开（apps 里带 dsh 时会自动开）'));
      }
      if (plan.skills.length) {
        console.log(info('Skill 深链只添加仓库，还要在 Skills → 发现 里勾选安装；清单见 ~/.agent-collect/out/skills.md'));
      }
    }
    // 只有真的点开过才记为已装，避免 status 撒谎
    if (shouldOpen) {
      for (const m of plan.mcp) recordInstall(m.entry.id, { mode: 'cc-switch', apps: m.apps, repo: repoRoot });
      for (const s of plan.skills) recordInstall(s.entry.id, { mode: 'cc-switch', repo: s.repo });
    }
  }

  if (plan.manual.length) {
    console.log(warn(`有 ${plan.manual.length} 条要手动执行，命令已写到 ~/.agent-collect/out/manual.md`));
    for (const m of plan.manual) {
      console.log(`\n  ${m.entry.id}:`);
      for (const c of m.commands) console.log(`    ${c}`);
    }
  }

  if (dshFailed) process.exitCode = 1;
}

// ---------------------------------------------------------------- export

function cmdExport(args) {
  const { entries, problems } = loadOrFail();
  if (problems.length) {
    printProblems(problems);
    process.exitCode = 1;
    return;
  }
  const selected = selectEntries(entries, args);
  if (!selected.length) {
    console.error('没指定条目。用 ac export --all，或 ac export <id>...');
    process.exitCode = 1;
    return;
  }
  const plan = buildPlan(selected);
  const links = collectLinks(plan);
  const servers = {};
  for (const m of plan.mcp) servers[m.name] = m.server;
  const written = writeArtifacts({
    servers,
    apps: [...new Set(plan.mcp.flatMap((m) => m.apps))],
    skillRepos: plan.skills.map((s) => ({
      repo: s.repo,
      directory: s.directory,
      branch: s.branch,
      skills: s.skills,
      preset: s.preset,
    })),
    manual: plan.manual.map((m) => ({ id: m.entry.id, name: m.entry.name, commands: m.commands })),
    links,
  });
  for (const f of written) console.log(ok(f));
  warnOutSecrets();
  if (plan.missingEnv.length) {
    console.log(warn(`缺少环境变量：${plan.missingEnv.join('、')}（生成的 MCP 配置里对应值为空）`));
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------- status

function installedMap(entries) {
  const map = new Map();
  let bundles = [];
  try {
    bundles = dshPlugins();
  } catch {
    bundles = [];
  }
  const state = readState();
  for (const e of entries) {
    let installed = false;
    const evidence = [];
    if (e.kind === 'plugin' && e.install?.dsh?.package) {
      if (bundles.includes(e.install.dsh.package)) {
        installed = true;
        evidence.push('DSH bundle');
      }
    }
    if (e.kind === 'mcp' && e.server?.name) {
      const hits = findExistingServer(e.server.name, path.join(dshProfileDir(), 'cordis.patch.yml'));
      if (hits.length) {
        installed = true;
        evidence.push(...hits);
      }
    }
    if (e.kind === 'skill') {
      const names = e.skills || [];
      const roots = [
        path.join(dshHome(), 'skills'),
        path.join(process.env.USERPROFILE || process.env.HOME || '', '.dsh', 'skills'),
        path.join(process.env.USERPROFILE || process.env.HOME || '', '.cc-switch', 'skills'),
      ];
      const found = names.filter((n) => roots.some((r) => fs.existsSync(path.join(r, n))));
      if (found.length) {
        installed = true;
        evidence.push(`skills: ${found.join(',')}`);
      }
    }
    if (state.entries?.[e.id]) evidence.push('ac 记录');
    map.set(e.id, { installed, evidence });
  }
  return map;
}

function cmdStatus(args) {
  const { entries } = loadOrFail();
  const installed = installedMap(entries);
  const rows = entries.map((e) => {
    const s = installed.get(e.id);
    return [e.id, s.installed ? '已装' : '未装', s.evidence.join(' / ') || '-'];
  });
  console.log(table(['id', '本机', '依据'], rows));
  const missing = entries.filter((e) => !installed.get(e.id).installed);
  if (missing.length) {
    console.log(`\n还有 ${missing.length} 条没装：ac install ${missing.map((e) => e.id).join(' ')}`);
  }
  if (flag(args, 'json')) {
    console.log(JSON.stringify(Object.fromEntries(installed), null, 2));
  }
}

// ---------------------------------------------------------------- env

function requiredEnv(entries) {
  const vars = new Map();
  for (const e of entries) {
    for (const name of e.requires?.env || []) {
      if (!vars.has(name)) vars.set(name, []);
      vars.get(name).push(e.id);
    }
  }
  return vars;
}

function cmdEnv(args) {
  const { entries } = loadOrFail();
  const vars = requiredEnv(entries);
  if (!vars.size) {
    console.log('清单里没有任何需要密钥的条目。');
    return;
  }

  if (flag(args, 'init')) {
    if (fs.existsSync(envPath)) {
      console.log(warn(`${envPath} 已存在，没动它（要重写请先自己备份删除）`));
    } else {
      fs.mkdirSync(path.dirname(envPath), { recursive: true });
      const lines = [
        '# agent-collect 密钥。这个文件不进 git，也不要发给任何人。',
        '# 只写 KEY=VALUE，不要 export、不要引号；留空视为没配。',
        '# 也可以不建这个文件，改用系统环境变量（优先级更高）。',
        '',
      ];
      for (const [name, ids] of vars) {
        lines.push(`# 用到它的条目：${ids.join('、')}`);
        lines.push(`${name}=`);
        lines.push('');
      }
      fs.writeFileSync(envPath, lines.join('\n'), 'utf8');
      console.log(ok(`已生成模板 ${envPath}`));
      console.log(info('填好值之后跑 ac doctor 确认；ac env 可以随时回来看状态。'));
    }
  }

  const rows = [];
  for (const [name, ids] of vars) {
    const value = lookupEnv(name);
    rows.push([
      name,
      value ? '已配置' : '缺失',
      value ? envSourceOf(name) : '-',
      ids.join(', '),
    ]);
  }
  console.log(table(['变量', '状态', '来源', '用到它的条目'], rows));
  console.log(`\n模板：${envPath}（ac env --init 生成）`);
  if (rows.some((r) => r[1] === '缺失')) process.exitCode = 1;
}

// ---------------------------------------------------------------- verify / hooks

function cmdVerify(args) {
  const { problems, warnings } = runVerify();
  for (const w of warnings) console.log(warn(w));
  if (!problems.length) {
    console.log(ok('校验通过：catalog、README、vendor 三者一致'));
    warnOutSecrets();
    return;
  }
  console.error(bad(`发现 ${problems.length} 个问题：`));
  for (const p of problems) {
    console.error(`  ✗ ${p.message}`);
    if (p.fix) console.error(`      修：${p.fix}`);
  }
  console.error('\n修完再跑一次 ac verify；提交时 pre-commit hook 也会拦。');
  process.exitCode = 1;
  if (flag(args, 'json')) console.log(JSON.stringify(problems, null, 2));
}

function hookScript() {
  return `#!/bin/sh
${HOOK_MARK}
# 提交前校验 catalog / README / vendor 是否同步。移除：node tools/ac/ac.mjs hooks remove
NODE_BIN="$(command -v node 2>/dev/null || true)"
if [ -z "$NODE_BIN" ] && [ -n "$DSH_HOME" ] && [ -d "$DSH_HOME/dsh-runtimes" ]; then
  NODE_BIN="$(ls -d "$DSH_HOME"/dsh-runtimes/*/dependencies/node/bin/node.exe 2>/dev/null | head -n1)"
fi
if [ -z "$NODE_BIN" ]; then
  echo "! agent-collect: 没找到 node，跳过校验"
  exit 0
fi
"$NODE_BIN" tools/ac/ac.mjs verify || {
  echo ""
  echo "提交被拦下：按上面的提示修完，再运行 node tools/ac/ac.mjs verify"
  exit 1
}
`;
}

function cmdHooks(args) {
  const action = args.ids[0] || 'status';
  const gitDir = path.join(repoRoot, '.git');
  const hookFile = path.join(gitDir, 'hooks', 'pre-commit');

  if (action === 'status') {
    if (!fs.existsSync(gitDir)) {
      console.log(warn('当前目录不是 git 仓库'));
      return;
    }
    if (!fs.existsSync(hookFile)) {
      console.log(warn('未安装 pre-commit hook：运行 ac hooks install'));
      return;
    }
    const text = fs.readFileSync(hookFile, 'utf8');
    console.log(
      text.includes(HOOK_MARK)
        ? ok('pre-commit hook 已安装（提交前会跑 ac verify）')
        : warn('pre-commit 存在但不是本工具装的，没动它'),
    );
    return;
  }

  if (!fs.existsSync(gitDir)) throw new Error('当前目录不是 git 仓库，装不了 hook');

  if (action === 'install') {
    if (fs.existsSync(hookFile)) {
      const text = fs.readFileSync(hookFile, 'utf8');
      if (!text.includes(HOOK_MARK)) {
        throw new Error(`已存在别的 pre-commit hook（${hookFile}），先手动合并或删掉再来`);
      }
    }
    fs.mkdirSync(path.dirname(hookFile), { recursive: true });
    fs.writeFileSync(hookFile, hookScript(), 'utf8');
    try {
      fs.chmodSync(hookFile, 0o755);
    } catch {
      /* Windows 上 chmod 常常无效，git 照样会跑 */
    }
    console.log(ok(`已安装 pre-commit hook：${hookFile}`));
    console.log(info('以后每次 commit 前都会跑 ac verify，不同步就拒绝提交'));
    return;
  }

  if (action === 'remove') {
    if (!fs.existsSync(hookFile)) {
      console.log(warn('本来就没装'));
      return;
    }
    const text = fs.readFileSync(hookFile, 'utf8');
    if (!text.includes(HOOK_MARK)) throw new Error('这个 hook 不是本工具装的，没动它');
    fs.unlinkSync(hookFile);
    console.log(ok('已移除 pre-commit hook'));
    return;
  }

  throw new Error(`未知操作：${action}（可用 install / remove / status）`);
}

// ---------------------------------------------------------------- doctor / readme / add

function cmdDoctor() {
  const checks = runDoctor();
  const icon = { ok: '✓', warn: '!', bad: '✗' };
  for (const c of checks) {
    console.log(`  ${icon[c.level] || '?'} ${c.label}${c.detail ? `  ${c.detail}` : ''}`);
  }
  const bads = checks.filter((c) => c.level === 'bad').length;
  const warns = checks.filter((c) => c.level === 'warn').length;
  console.log(`\n${checks.length} 项检查：${bads} 个问题，${warns} 个提醒`);
  if (bads) process.exitCode = 1;
}

function cmdReadme(args) {
  const { changed, file } = writeReadme({ check: flag(args, 'check') });
  if (flag(args, 'check')) {
    if (changed) {
      console.error(bad('README 和 catalog 不一致，跑 ac readme 重新生成'));
      process.exitCode = 1;
    } else console.log(ok('README 与 catalog 一致'));
    return;
  }
  console.log(changed ? ok(`已重新生成 ${file}`) : ok('README 已是最新，无需改动'));
}

function cmdAdd(args) {
  const target = args.ids[0];
  if (!target) {
    console.error(`用法：${ALIAS} add <本机路径 | owner/repo> [--kind skill|mcp|plugin] [--host dsh]`);
    process.exitCode = 1;
    return;
  }
  const file = addEntry(target, {
    kind: args.flags.kind,
    host: args.flags.host,
    repo: args.flags.repo,
  });
  console.log(ok(`已生成 ${file}`));
  console.log(info('打开它，把 summary / features / notes 里的 TODO 换成中文说明，再跑 ac list 自检。'));
}

// ---------------------------------------------------------------- help

function cmdHelp() {
  console.log(`ac — agent-collect 安装器

  ${ALIAS} list [--kind mcp|skill|plugin] [--managed cc-switch|agent-collect|manual] [--installed] [--json]
  ${ALIAS} plan <id...> | --all              干跑，看会做什么
  ${ALIAS} install <id...> | --all [--apply] [--no-open] [--no-deps]
  ${ALIAS} export <id...> | --all            只生成导入文件，不执行任何写入
  ${ALIAS} status                            清单 vs 本机对账
  ${ALIAS} verify                            校验 catalog / README / vendor 是否同步（提交前必跑）
  ${ALIAS} hooks [install|remove|status]      安装 pre-commit 校验钩子
  ${ALIAS} env [--init]                      看/生成密钥模板
  ${ALIAS} doctor                            环境自检
  ${ALIAS} readme [--check]                  从 catalog 重新生成 README
  ${ALIAS} add <路径|owner/repo> [--kind]     生成新条目骨架

约定：
  · 默认干跑，只有 install --apply 才会写文件 / 唤起 cc-switch
  · cc-switch 负责 MCP 与 Skill；DSH 插件由 ac 直接写 profile
  · 密钥只从环境变量或 ~/.agent-collect/.env 读取，不进仓库
`);
}

// ---------------------------------------------------------------- main

function main() {
  const { command, args } = parseArgs(process.argv.slice(2));
  switch (command) {
    case 'list':
      return cmdList(args);
    case 'plan':
      return cmdPlan(args);
    case 'install':
      return cmdInstall(args);
    case 'export':
      return cmdExport(args);
    case 'status':
      return cmdStatus(args);
    case 'env':
      return cmdEnv(args);
    case 'verify':
      return cmdVerify(args);
    case 'hooks':
      return cmdHooks(args);
    case 'doctor':
      return cmdDoctor();
    case 'readme':
      return cmdReadme(args);
    case 'add':
      return cmdAdd(args);
    case 'help':
    case '--help':
    case '-h':
      return cmdHelp();
    default:
      console.error(`未知命令：${command}\n`);
      cmdHelp();
      process.exitCode = 1;
  }
}

try {
  main();
} catch (err) {
  console.error(bad(err.message));
  process.exitCode = 1;
}
