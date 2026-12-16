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
  envSourceOf,
  lookupEnv,
} from './lib/catalog.mjs';
import {
  magpieServerSpec,
  serverEnvVars,
  mcpAddCommandString,
  runMagpieMcpAdd,
  skillGuiSteps,
  magpiePluginSteps,
  findExistingServer,
  libraryMcpNames,
  librarySkillNames,
  magpieStatus,
  writeArtifacts,
} from './lib/magpie.mjs';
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
    gui: [],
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

    // magpie 库页 GUI 管理的插件（billion-context 等）：无 CLI，只输出步骤
    if (e.managed_by === 'magpie' && e.kind === 'plugin') {
      plan.gui.push({ entry: e, steps: magpiePluginSteps(e) });
      continue;
    }

    if (e.kind === 'mcp') {
      const spec = magpieServerSpec(e);
      const envVars = serverEnvVars(e);
      for (const name of envVars) if (!plan.envUsed.includes(name)) plan.envUsed.push(name);
      // 透传模式下密钥不进命令参数；这里只提醒「环境里找不到该变量」，不阻断安装
      const missing = envVars.filter((n) => !lookupEnv(n));
      for (const name of missing) if (!plan.missingEnv.includes(name)) plan.missingEnv.push(name);
      const existing = findExistingServer(spec.name, path.join(dshProfileDir(), 'cordis.patch.yml'));
      const inLibrary = libraryMcpNames().includes(spec.name);
      if (existing.length || inLibrary) {
        const where = [...existing, ...(inLibrary ? ['magpie 库'] : [])].join(' / ');
        plan.warnings.push(
          `${e.id}: 已有同名 MCP（${where}），ac 会调 magpie library mcp add 更新它（env 以 \${NAME} 引用写入，不含明文密钥）。`,
        );
      }
      plan.mcp.push({
        entry: e,
        name: spec.name,
        spec,
        apps: e.apps || [],
        missing,
        command: mcpAddCommandString(spec, e.apps || []),
      });
      continue;
    }

    if (e.kind === 'skill') {
      const mg = e.install?.magpie || {};
      plan.skills.push({
        entry: e,
        repo: mg.repo || e.upstream?.repo,
        directory: mg.directory || e.upstream?.path || '',
        branch: mg.branch || e.upstream?.ref || 'main',
        local: mg.local || '',
        skills: e.skills || (e.upstream?.path ? [path.basename(e.upstream.path)] : []),
        steps: skillGuiSteps(e),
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
    lines.push(`[magpie]    ${m.entry.id.padEnd(24)} MCP → ${m.apps.join(', ') || '(未指定 agent)'}`);
  }
  for (const s of plan.skills) {
    const what = s.skills.length ? s.skills.join('、') : '（仓库内全部）';
    const src = s.local ? `本地 ${s.local}` : `仓库 ${s.repo}`;
    lines.push(`[magpie]    ${s.entry.id.padEnd(24)} ${src} → 装 ${what}（GUI）`);
  }
  for (const g of plan.gui) {
    lines.push(`[magpie]    ${g.entry.id.padEnd(24)} 库页 GUI 管理（${g.entry.install?.magpie?.resource || g.entry.id}）`);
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

function printPlan(plan) {
  if (plan.missingEnv.length) {
    console.log(warn(`以下环境变量未在系统环境 / .env 中找到：${plan.missingEnv.join('、')}`));
    console.log('    magpie 以 ${NAME} 引用透传，agent 运行时需能读到它们；请设成系统环境变量。');
  }
  for (const w of plan.warnings) console.log(warn(w));
  const lines = planLines(plan);
  if (!lines.length) {
    console.log('没有可安装的条目。');
    return;
  }
  console.log('将处理以下条目：\n');
  for (const l of lines) console.log('  ' + l);
  for (const m of plan.mcp) {
    console.log(`\n  ${m.entry.id} 将执行：${m.command}`);
  }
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
    console.log(`\n这是干跑。确认无误后加 --apply 执行（会写 DSH profile、调 magpie CLI 装 MCP、生成导入文件）。`);
    return;
  }
  if (plan.missingEnv.length) {
    console.log(warn(`环境变量 ${plan.missingEnv.join('、')} 未在系统环境 / .env 中找到；magpie 以 \${NAME} 引用透传，请确保 agent 运行时能读到它们。`));
  }

  // 1) 落盘导入文件（MCP 配置里 env 是 ${NAME} 引用，不含明文密钥；Skill 是 GUI 步骤清单）
  const servers = {};
  for (const m of plan.mcp) {
    servers[m.name] = m.spec.transport === 'stdio'
      ? { command: m.spec.command, args: m.spec.args, ...(m.spec.env ? { env: m.spec.env } : {}) }
      : { url: m.spec.url, ...(m.spec.headers ? { headers: m.spec.headers } : {}) };
  }
  const skillRepos = plan.skills.map((s) => ({
    repo: s.repo,
    directory: s.directory,
    branch: s.branch,
    local: s.local,
    skills: s.skills,
    agents: (s.entry.apps || []).join(', '),
  }));
  const artifacts = writeArtifacts({
    servers,
    apps: [...new Set(plan.mcp.flatMap((m) => m.apps))],
    skillRepos,
    manual: plan.manual.map((m) => ({ id: m.entry.id, name: m.entry.name, commands: m.commands })),
  });
  if (artifacts.length) {
    console.log(ok(`导入文件已生成：${artifacts.length} 个，在 ~/.agent-collect/out/`));
  }

  // 2) DSH 插件：ac 自己写
  let failed = 0;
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
          failed++;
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
      failed++;
    }
  }

  // 3) MCP：ac 直接调 magpie CLI 写入（密钥以 ${NAME} 引用透传，不进命令参数）
  if (plan.mcp.length) {
    const mg = magpieStatus();
    if (!mg.installed) {
      console.log(warn('没找到 magpie：请手动把 ~/.agent-collect/out/mcp-servers.json 粘进客户端，或装好 magpie 后重跑'));
      failed += plan.mcp.length;
    } else {
      for (const m of plan.mcp) {
        const res = runMagpieMcpAdd(m.spec, m.apps);
        if (res.ok) {
          console.log(ok(`${m.entry.id}：已经 magpie library mcp add 写入（${m.apps.join(', ') || '默认 agent'}）`));
          recordInstall(m.entry.id, { mode: 'magpie', apps: m.apps, repo: repoRoot });
        } else {
          console.log(bad(`${m.entry.id}：magpie 安装失败 — ${res.error}`));
          failed++;
        }
      }
      console.log(info('密钥以 ${NAME} 引用写入，agent 运行时从系统环境解析；请确保对应环境变量已设置。重启 agent 生效。'));
    }
  }

  // 4) Skill：magpie 无 CLI add，输出 GUI 步骤（清单见 out/skills.md）
  for (const s of plan.skills) {
    console.log(info(`${s.entry.id}：Skill 需在 magpie GUI 添加 —`));
    for (const step of s.steps) console.log(`    · ${step}`);
  }

  // 5) magpie 库页 GUI 管理的插件（billion-context 等）
  for (const g of plan.gui) {
    console.log(info(`${g.entry.id}：在 magpie 库页开启 —`));
    for (const step of g.steps) console.log(`    · ${step}`);
  }

  if (plan.manual.length) {
    console.log(warn(`有 ${plan.manual.length} 条要手动执行，命令已写到 ~/.agent-collect/out/manual.md`));
    for (const m of plan.manual) {
      console.log(`\n  ${m.entry.id}:`);
      for (const c of m.commands) console.log(`    ${c}`);
    }
  }

  if (failed) process.exitCode = 1;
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
  const servers = {};
  for (const m of plan.mcp) {
    servers[m.name] = m.spec.transport === 'stdio'
      ? { command: m.spec.command, args: m.spec.args, ...(m.spec.env ? { env: m.spec.env } : {}) }
      : { url: m.spec.url, ...(m.spec.headers ? { headers: m.spec.headers } : {}) };
  }
  const written = writeArtifacts({
    servers,
    apps: [...new Set(plan.mcp.flatMap((m) => m.apps))],
    skillRepos: plan.skills.map((s) => ({
      repo: s.repo,
      directory: s.directory,
      branch: s.branch,
      local: s.local,
      skills: s.skills,
      agents: (s.entry.apps || []).join(', '),
    })),
    manual: plan.manual.map((m) => ({ id: m.entry.id, name: m.entry.name, commands: m.commands })),
  });
  for (const f of written) console.log(ok(f));
  warnOutSecrets();
  if (plan.missingEnv.length) {
    console.log(warn(`环境变量 ${plan.missingEnv.join('、')} 未找到；MCP 配置里以 \${NAME} 引用写入，agent 运行时需能读到`));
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
  const libMcp = libraryMcpNames();
  const libSkills = librarySkillNames();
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
      if (libMcp.includes(e.server.name)) {
        installed = true;
        evidence.push('magpie 库');
      }
    }
    if (e.kind === 'skill') {
      const names = e.skills || [];
      const roots = [
        path.join(dshHome(), 'skills'),
        path.join(process.env.USERPROFILE || process.env.HOME || '', '.dsh', 'skills'),
        path.join(process.env.USERPROFILE || process.env.HOME || '', '.agents', 'skills'),
      ];
      const found = names.filter(
        (n) => roots.some((r) => fs.existsSync(path.join(r, n))) || libSkills.includes(n),
      );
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

  ${ALIAS} list [--kind mcp|skill|plugin] [--managed magpie|agent-collect|manual] [--installed] [--json]
  ${ALIAS} plan <id...> | --all              干跑，看会做什么
  ${ALIAS} install <id...> | --all [--apply] [--no-deps]
  ${ALIAS} export <id...> | --all            只生成导入文件，不执行任何写入
  ${ALIAS} status                            清单 vs 本机对账
  ${ALIAS} verify                            校验 catalog / README / vendor 是否同步（提交前必跑）
  ${ALIAS} hooks [install|remove|status]      安装 pre-commit 校验钩子
  ${ALIAS} env [--init]                      看/生成密钥模板
  ${ALIAS} doctor                            环境自检
  ${ALIAS} readme [--check]                  从 catalog 重新生成 README
  ${ALIAS} add <路径|owner/repo> [--kind]     生成新条目骨架

约定：
  · 默认干跑，只有 install --apply 才会写文件 / 调 magpie CLI 装 MCP
  · magpie 负责 MCP（CLI 直装）与 Skill / 库页插件（GUI 步骤）；DSH 插件由 ac 直接写 profile
  · 密钥以 \${env:NAME} 引用写入，值放 ~/.agent-collect/.env 或系统环境变量，不进仓库、不进命令参数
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
