/**
 * 明文密钥自查：只认「一看就像密钥」的形状，并且永远不回显明文。
 *
 * 为什么单独一个模块：`verify` 拿它拦仓库里漏进来的 key（硬失败），
 * `ac install` / `ac env` 拿它提醒 ~/.agent-collect/out 里那些「本来就要落盘」的副本（软提醒）。
 *
 * 输出里只有文件名、行号和长度，没有 key 本身——这条是硬性的，
 * 否则「自查」就变成新的泄露通道。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { outDir, repoRoot } from './paths.mjs';

/** 目前只拦 OpenAI 风格的 sk- 密钥；宁可少拦，也不要误伤正常字符串。 */
const PATTERNS = [
  { kind: 'sk-', re: /\bsk-[A-Za-z0-9_-]{20,}/g },
];

const SKIP_DIRS = new Set(['.git', 'node_modules', '.cache', 'dist-tmp']);
const MAX_BYTES = 8 * 1024 * 1024;
/** 同一个文件最多报几条，避免一个巨大的日志刷屏。 */
const MAX_PER_FILE = 5;

function isBinary(buf) {
  // 简单判定：出现 NUL 就当二进制跳过
  const n = Math.min(buf.length, 4096);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

function mask(match) {
  // 只保留「sk-」这类前缀形状和长度，中间全遮掉
  const head = match.slice(0, match.indexOf('-') + 1);
  return `${head}***（共 ${match.length} 位）`;
}

export function scanText(text) {
  const hits = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const { kind, re } of PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(lines[i])) !== null) {
        hits.push({ kind, line: i + 1, masked: mask(m[0]) });
      }
    }
  }
  return hits;
}

export function scanFile(file) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return [];
  }
  if (!stat.isFile() || stat.size > MAX_BYTES) return [];
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch {
    return [];
  }
  if (isBinary(buf)) return [];
  return scanText(buf.toString('utf8')).slice(0, MAX_PER_FILE);
}

/** 递归扫一棵树，返回 [{ file, line, kind, masked }]。 */
export function scanTree(root, { skipDirs = SKIP_DIRS } = {}) {
  const hits = [];
  const walk = (dir, depth) => {
    if (depth > 8) return;
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (skipDirs.has(item.name)) continue;
        walk(full, depth + 1);
      } else if (item.isFile()) {
        for (const hit of scanFile(full)) hits.push({ file: full, ...hit });
      }
    }
  };
  walk(root, 0);
  return hits;
}

/** 仓库里出现明文密钥 = 提交级事故，verify 会拿它当问题。 */
export function scanRepo() {
  return scanTree(repoRoot);
}

/**
 * 用 git 判断哪些路径被 .gitignore 忽略。
 * 忽略的文件进不了提交，但仍是「工作区里躺着明文」，所以只提醒不拦；
 * 没被忽略的才可能是提交级事故，应当直接失败。
 */
export function partitionIgnored(relPaths, cwd = repoRoot) {
  const uniq = [...new Set(relPaths)];
  if (!uniq.length) return { ignored: new Set(), rest: [] };
  const res = spawnSync('git', ['check-ignore', '--stdin'], {
    cwd,
    input: uniq.join('\n') + '\n',
    encoding: 'utf8',
  });
  if (res.error || (res.status !== 0 && res.status !== 1)) {
    return { ignored: new Set(), rest: uniq };
  }
  const ignored = new Set(
    String(res.stdout || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return { ignored, rest: uniq.filter((p) => !ignored.has(p)) };
}

/** ~/.agent-collect/out 里的副本是安装产物，提醒即可，不算错。 */
export function scanOut() {
  if (!fs.existsSync(outDir)) return [];
  return scanTree(outDir, { skipDirs: new Set() });
}
