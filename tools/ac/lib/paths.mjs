/**
 * 路径与宿主探测。所有路径计算集中在这里，方便测试时用环境变量覆盖。
 *
 * 可覆盖的环境变量：
 *   AC_STATE_DIR     状态/产物目录（默认 ~/.agent-collect）
 *   DSH_PROFILE_DIR  DSH profile 目录（默认 ~/.dsh/profiles/<DSH_PROFILE|desktop>）
 *   DSH_HOME         DSH 数据目录（默认 ~/.dsh）
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const libDir = path.dirname(fileURLToPath(import.meta.url));

export const repoRoot = path.resolve(libDir, '../../..');
export const catalogDir = path.join(repoRoot, 'catalog');
export const vendorDir = path.join(repoRoot, 'vendor');

export const stateDir = process.env.AC_STATE_DIR || path.join(os.homedir(), '.agent-collect');
export const outDir = path.join(stateDir, 'out');
export const statePath = path.join(stateDir, 'state.json');
export const envPath = path.join(stateDir, '.env');

export const home = os.homedir();
export const isWindows = process.platform === 'win32';

export function dshHome() {
  return process.env.DSH_HOME || path.join(home, '.dsh');
}

/** 返回 DSH profile 目录；找不到时返回首选路径（调用方负责报错）。 */
export function dshProfileDir() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR;

  const profile = process.env.DSH_PROFILE || 'desktop';
  const preferred = path.join(dshHome(), 'profiles', profile);
  if (fs.existsSync(path.join(preferred, 'package.json'))) return preferred;

  const profilesRoot = path.join(dshHome(), 'profiles');
  try {
    const found = fs
      .readdirSync(profilesRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(profilesRoot, d.name))
      .filter((p) => fs.existsSync(path.join(p, 'package.json')));
    if (found.length) return found[0];
  } catch {
    /* 没有 profiles 目录 */
  }
  return preferred;
}

/** 各客户端的数据目录，用于探测「这台机器装了哪些宿主」。 */
export function appDirs() {
  return {
    claude: [path.join(home, '.claude'), path.join(home, '.claude.json')],
    codex: [path.join(home, '.codex')],
    gemini: [path.join(home, '.gemini')],
    dsh: [dshHome()],
    opencode: [path.join(home, '.config', 'opencode')],
    hermes: [path.join(home, '.hermes')],
    pi: [path.join(home, '.pi')],
    mcode: [path.join(home, '.minimax')],
    agy: [path.join(home, '.agy')],
    grokbuild: [path.join(home, '.grok')],
  };
}

export function detectHosts() {
  const dirs = appDirs();
  const out = {};
  for (const [app, candidates] of Object.entries(dirs)) {
    out[app] = candidates.some((p) => fs.existsSync(p));
  }
  return out;
}

/** magpie 安装位置：优先 PATH 上的命令（magpie.com / magpie），其次已知安装目录。 */
export function findMagpie() {
  const fromPath = findBin('magpie');
  if (fromPath) return fromPath;
  const candidates = [];
  if (isWindows) {
    if (process.env.LOCALAPPDATA) {
      candidates.push(
        path.join(process.env.LOCALAPPDATA, 'Programs', 'magpie', 'magpie.com'),
        path.join(process.env.LOCALAPPDATA, 'Programs', 'magpie', 'magpie.exe'),
      );
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/magpie.app/Contents/MacOS/magpie', '/usr/local/bin/magpie');
  } else {
    candidates.push('/usr/bin/magpie', '/usr/local/bin/magpie', path.join(home, '.local', 'bin', 'magpie'));
  }
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** magpie 配置目录：MAGPIE_CONFIG_DIR > XDG_CONFIG_HOME/magpie > ~/.config/magpie。 */
export function magpieConfigDir() {
  if (process.env.MAGPIE_CONFIG_DIR) return process.env.MAGPIE_CONFIG_DIR;
  const xdg = process.env.XDG_CONFIG_HOME;
  return path.join(xdg || path.join(home, '.config'), 'magpie');
}

export function magpieLibraryPath() {
  return path.join(magpieConfigDir(), 'library.json');
}

/** 读 magpie gateway.json 里记录的版本号（运行实例写的）。 */
export function magpieVersion() {
  try {
    const raw = fs.readFileSync(path.join(magpieConfigDir(), 'gateway.json'), 'utf8');
    const gateway = JSON.parse(raw);
    return gateway.version || null;
  } catch {
    return null;
  }
}

export function rel(abs) {
  return path.relative(repoRoot, abs).split(path.sep).join('/');
}

/** 在 PATH 里找可执行文件（不 spawn，避免管道限制）。 */
export function findBin(name) {
  const exts = isWindows ? (process.env.PATHEXT || '.COM;.EXE;.CMD;.BAT').split(';') : [''];
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext.toLowerCase());
      const candidateUpper = path.join(dir, name + ext);
      for (const c of [candidate, candidateUpper]) {
        try {
          if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
        } catch {
          /* 无权限的目录跳过 */
        }
      }
    }
  }
  return null;
}

/**
 * 找 pnpm：profile 记录 → DSH 自带 runtime → PATH。
 * 返回 { script, node } 或 { bin }，都没有则 null。
 */
export function findPnpm() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dshProfileDir(), 'package.json'), 'utf8'));
    if (pkg.pnpm && fs.existsSync(pkg.pnpm)) {
      const node = pkg.node && fs.existsSync(pkg.node) ? pkg.node : null;
      return { script: pkg.pnpm, node };
    }
  } catch {
    /* 没有 profile 或没有该字段 */
  }

  const runtimes = path.join(dshHome(), 'dsh-runtimes');
  try {
    for (const rt of fs.readdirSync(runtimes)) {
      const base = path.join(runtimes, rt, 'dependencies');
      const script = path.join(base, 'pnpm', 'bin', 'pnpm.mjs');
      if (!fs.existsSync(script)) continue;
      const nodeCandidates = [path.join(base, 'node', 'bin', 'node.exe'), path.join(base, 'node', 'bin', 'node')];
      const node = nodeCandidates.find((p) => fs.existsSync(p)) || null;
      return { script, node };
    }
  } catch {
    /* 没有 runtimes 目录 */
  }

  const bin = findBin('pnpm');
  return bin ? { bin } : null;
}
