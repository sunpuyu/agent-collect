/**
 * DSH 插件安装（cc-switch 管不了的部分）。
 *
 * 机制（本机 profile 已实测）：
 *   1. profile/package.json 的 dependencies 里加 "@local/xxx": "link:<绝对路径>"
 *   2. dsh.profile.bundles 里追加同一个包名
 *   3. 在该 profile 目录跑 pnpm install（nodeLinker: hoisted）
 *   4. 重启 DSH 生效
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { repoRoot, dshProfileDir, findPnpm } from './paths.mjs';

export function profilePackagePath(profileDir = dshProfileDir()) {
  return path.join(profileDir, 'package.json');
}

export function readProfile(profileDir = dshProfileDir()) {
  const file = profilePackagePath(profileDir);
  if (!fs.existsSync(file)) {
    throw new Error(`找不到 DSH profile：${file}（DSH 装好并启动过一次才会有）`);
  }
  return { profileDir, file, pkg: JSON.parse(fs.readFileSync(file, 'utf8')) };
}

export function dshPlugins(profileDir = dshProfileDir()) {
  try {
    const { pkg } = readProfile(profileDir);
    return pkg?.dsh?.profile?.bundles || [];
  } catch {
    return [];
  }
}

/** 计算需要改什么，不落盘。支持两种来源：本地 link（自研）、npm 包（开源）。 */
export function planPluginInstall(entry, profileDir = dshProfileDir()) {
  const { file, pkg } = readProfile(profileDir);
  const conf = entry.install?.dsh;
  if (!conf?.package) throw new Error(`${entry.id}: install.dsh.package 缺失`);

  const sourceAbs = entry.local?.path ? path.resolve(repoRoot, entry.local.path) : null;
  if (!conf.link && !sourceAbs) {
    if (!entry.upstream) {
      throw new Error(`${entry.id}: 既不是 link 也没有 upstream，不知道怎么装`);
    }
  }
  if (conf.link) {
    if (!sourceAbs) throw new Error(`${entry.id}: link 模式必须有 local.path`);
    if (!fs.existsSync(sourceAbs)) throw new Error(`${entry.id}: 源码目录不存在 ${sourceAbs}`);
  }

  // link 用本地路径；否则用 npm 版本范围（默认 latest）
  const spec = conf.link ? `link:${sourceAbs.replace(/\\/g, '/')}` : conf.spec || 'latest';
  const deps = pkg.dependencies || {};
  const bundles = pkg?.dsh?.profile?.bundles || [];
  const changes = [];
  if (deps[conf.package] !== spec) changes.push(`dependencies["${conf.package}"] = ${spec}`);
  if (!bundles.includes(conf.package)) changes.push(`bundles += ${conf.package}`);

  return {
    file,
    pkg,
    profileDir,
    packageName: conf.package,
    spec,
    sourceAbs,
    isLink: Boolean(conf.link),
    changes,
  };
}

function runPnpm(profileDir, runDeps) {
  if (!runDeps) return { skipped: true };
  const pnpm = findPnpm();
  if (!pnpm) return { error: '没找到 pnpm（profile 未记录、DSH runtime 里也没有）' };

  let result;
  if (pnpm.script) {
    result = spawnSync(pnpm.node || process.execPath, [pnpm.script, 'install'], {
      cwd: profileDir,
      stdio: 'inherit',
      windowsHide: true,
    });
  } else {
    result = spawnSync(pnpm.bin, ['install'], {
      cwd: profileDir,
      stdio: 'inherit',
      windowsHide: true,
      shell: process.platform === 'win32',
    });
  }
  if (result.error) return { error: result.error.message };
  return { code: result.status };
}

/** node_modules 里的包是否真的指向源码目录（link 改了但没重装时会是旧的）。 */
function linkInSync(profileDir, packageName, sourceAbs) {
  const installed = path.join(profileDir, 'node_modules', ...packageName.split('/'));
  try {
    const a = fs.realpathSync(installed);
    const b = fs.realpathSync(sourceAbs);
    const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
    return norm(a) === norm(b);
  } catch {
    return false;
  }
}

/** npm 包是否已经装进 profile（只看有没有，不校验版本；版本变化会体现为 dependencies 改动）。 */
function registryInstalled(profileDir, packageName) {
  const dir = path.join(profileDir, 'node_modules', ...packageName.split('/'));
  return fs.existsSync(path.join(dir, 'package.json'));
}

/** 落盘 + 可选跑 pnpm install。幂等：package.json 与 node_modules 都是目标状态就什么都不做。 */
export function applyPluginInstall(entry, { profileDir = dshProfileDir(), runDeps = true } = {}) {
  const plan = planPluginInstall(entry, profileDir);
  const needsSync = plan.isLink
    ? !linkInSync(profileDir, plan.packageName, plan.sourceAbs)
    : !registryInstalled(profileDir, plan.packageName);
  if (!plan.changes.length && !needsSync) {
    return { ...plan, status: 'already', pnpm: null };
  }

  if (plan.changes.length) {
    // 备份，改坏了能回滚
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(plan.file, `${plan.file}.bak-${stamp}`);

    const pkg = plan.pkg;
    pkg.dependencies = pkg.dependencies || {};
    pkg.dependencies[plan.packageName] = plan.spec;
    pkg.dsh = pkg.dsh || {};
    pkg.dsh.profile = pkg.dsh.profile || {};
    pkg.dsh.profile.bundles = pkg.dsh.profile.bundles || [];
    if (!pkg.dsh.profile.bundles.includes(plan.packageName)) {
      pkg.dsh.profile.bundles.push(plan.packageName);
    }
    fs.writeFileSync(plan.file, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  }

  const pnpm = needsSync ? runPnpm(profileDir, runDeps) : null;
  return { ...plan, status: plan.changes.length ? 'installed' : 'relinked', pnpm };
}

/** 找出 profile 里指向别处的 link 依赖（迁移后常见的「仓库不是安装源」问题）。 */
export function staleLinks(profileDir = dshProfileDir()) {
  try {
    const { pkg } = readProfile(profileDir);
    const out = [];
    for (const [name, spec] of Object.entries(pkg.dependencies || {})) {
      if (typeof spec !== 'string' || !spec.startsWith('link:')) continue;
      const target = spec.slice(5).replace(/\//g, path.sep);
      const insideRepo = path.resolve(target).startsWith(repoRoot + path.sep);
      if (!insideRepo) out.push({ name, target });
    }
    return out;
  } catch {
    return [];
  }
}
