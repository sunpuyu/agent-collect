/** 环境自检：清单健康度 + 本机前置条件 + 迁移遗留问题。 */
import fs from 'node:fs';
import path from 'node:path';
import {
  repoRoot,
  dshProfileDir,
  detectHosts,
  findBin,
  stateDir,
} from './paths.mjs';
import { loadCatalog, validateCatalog, lookupEnv, envSourceOf } from './catalog.mjs';
import { magpieStatus } from './magpie.mjs';
import { envDrift } from './drift.mjs';
import { dshPlugins, staleLinks } from './dsh.mjs';
import { readState } from './state.mjs';

const MIN_NODE_MAJOR = 20;

export function runDoctor() {
  const checks = [];
  const add = (level, label, detail = '') => checks.push({ level, label, detail });

  const major = Number(process.versions.node.split('.')[0]);
  if (major >= MIN_NODE_MAJOR) add('ok', `Node ${process.versions.node}`, '');
  else add('bad', `Node ${process.versions.node}`, `需要 ≥ ${MIN_NODE_MAJOR}`);

  const git = findBin('git');
  if (git) add('ok', 'git 可用', git);
  else add('warn', 'git 不可用', 'ac add / 以后 --direct 拉代码会用到');

  // 清单
  const entries = loadCatalog();
  add('ok', `清单 ${entries.length} 条`, entries.map((e) => e.id).join('、'));
  const problems = validateCatalog(entries);
  if (problems.length) {
    for (const p of problems) add('bad', '清单问题', p);
  } else {
    add('ok', '清单校验通过', '');
  }

  // 体积红线：单个条目目录 > 5MB 说明又想塞内容进来了
  for (const e of entries) {
    if (!e.local?.path) continue;
    const dir = path.resolve(repoRoot, e.local.path);
    if (!fs.existsSync(dir)) {
      add('bad', `${e.id} 源码缺失`, dir);
      continue;
    }
    const mb = dirSizeMb(dir);
    if (mb > 5) add('bad', `${e.id} 体积 ${mb.toFixed(1)}MB`, '自研源码也不该这么大，检查是否混入了素材/模板');
    else add('ok', `${e.id} 源码 ${mb.toFixed(1)}MB`, '');
  }

  // magpie
  const mg = magpieStatus();
  if (mg.installed) {
    add('ok', `magpie ${mg.version || '(版本未知)'}`, mg.bin);
    add('ok', 'magpie 配置目录', mg.configDir);
  } else {
    add('warn', '没找到 magpie', 'magpie 托管的 MCP/Skill 需要它；安装后重跑 ac doctor');
  }

  // 宿主
  const hosts = detectHosts();
  const detected = Object.entries(hosts).filter(([, v]) => v).map(([k]) => k);
  add(detected.length ? 'ok' : 'warn', `已装宿主：${detected.join('、') || '无'}`, '');

  // DSH
  const profileDir = dshProfileDir();
  if (fs.existsSync(path.join(profileDir, 'package.json'))) {
    add('ok', 'DSH profile', profileDir);
    const plugins = dshPlugins(profileDir);
    add('ok', `DSH 已启用 ${plugins.length} 个 bundle`, plugins.join('、'));
    for (const s of staleLinks(profileDir)) {
      add('warn', 'DSH link 指向仓库外', `${s.name} → ${s.target}（ac install 会改指回本仓库）`);
    }
  } else {
    add('warn', '没找到 DSH profile', profileDir);
  }

  // 环境变量
  const needed = new Set();
  for (const e of entries) for (const name of e.requires?.env || []) needed.add(name);
  for (const name of needed) {
    if (lookupEnv(name)) add('ok', `环境变量 ${name}`, `取自${envSourceOf(name)}`);
    else add('warn', `环境变量 ${name}`, '未设置；magpie 以 ${NAME} 引用透传，agent 运行时需能读到该环境变量');
  }

  // 密钥漂移：.env 里的 key 和已装配置里的是不是同一个（只比是否相同，不打印值）
  for (const d of envDrift(entries, lookupEnv)) {
    if (d.same) {
      add('ok', `key 一致 ${d.id}`, `${d.label}（${d.actualLen} 位）`);
    } else {
      add(
        'warn',
        `key 不一致 ${d.id}`,
        `${d.label} 里是 ${d.actualLen} 位、${d.varName} 在 .env 里是 ${d.expectedLen} 位；重跑 ac install，或去客户端里重存`,
      );
    }
  }

  // 状态目录与迁移遗留
  if (fs.existsSync(stateDir)) add('ok', '状态目录', stateDir);
  else add('ok', '状态目录待创建', stateDir);

  const state = readState();
  if (state.repo && path.resolve(state.repo) !== path.resolve(repoRoot)) {
    add('warn', '仓库挪过位置', `上次记录 ${state.repo}，现在是 ${repoRoot}；建议重跑 ac install`);
  }

  for (const legacy of ['skills', 'mcp', 'plugins']) {
    if (fs.existsSync(path.join(repoRoot, legacy))) {
      add('warn', `遗留目录 ${legacy}/`, '迁移后应只剩 vendor/、catalog/、tools/');
    }
  }

  return checks;
}

function dirSizeMb(dir) {
  let total = 0;
  const walk = (d) => {
    for (const item of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, item.name);
      if (item.name === 'node_modules' || item.name === '.git') continue;
      if (item.isDirectory()) walk(full);
      else if (item.isFile()) total += fs.statSync(full).size;
    }
  };
  walk(dir);
  return total / (1024 * 1024);
}
