/**
 * ac verify：提交前的强校验。
 *
 * 检查的都是一次真实疏忽会踩到的点：
 *   1. catalog 字段/描述/密钥是否合规
 *   2. README 是否与 catalog 同步（README 是生成物，手改必被抓）
 *   3. vendor/ 下有没有「加了代码但没登记」的孤儿工具
 *   4. catalog 指向的 local.path 是否真的存在
 *   5. 关键文档是否还在
 */
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, vendorDir, rel } from './paths.mjs';
import { loadCatalog, validateCatalog } from './catalog.mjs';
import { renderReadme } from './readme.mjs';
import { scanRepo, partitionIgnored } from './secrets.mjs';

const TOOL_MARKERS = ['package.json', 'SKILL.md'];
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'docs',
  'src',
  'test',
  'tests',
  'locale',
  'templates',
  'scripts',
  'examples',
  'references',
  'workflows',
  'assets',
]);

/** 找出 vendor/ 下所有「看起来是一个工具」的目录：含 package.json 或 SKILL.md。 */
function findToolDirs(root) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 4) return;
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (TOOL_MARKERS.some((m) => items.some((i) => i.isFile() && i.name === m))) {
      found.push(dir);
      return; // 命中就不再往下钻，避免把工具内部的 skill/ 也当成独立工具
    }
    for (const item of items) {
      if (!item.isDirectory() || SKIP_DIRS.has(item.name)) continue;
      walk(path.join(dir, item.name), depth + 1);
    }
  };
  if (fs.existsSync(root)) walk(root, 0);
  return found;
}

const normalize = (text) =>
  text.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trimEnd() + '\n';

export function runVerify() {
  const problems = [];
  const warnings = [];
  const add = (message, fix) => problems.push({ message, fix });

  const entries = loadCatalog();

  // 1) catalog 自身
  for (const p of validateCatalog(entries)) {
    add(p, '按提示修 catalog 里的字段');
  }

  // 2) 文件名 = id，减少「找错文件」
  for (const e of entries) {
    const expected = `${e.id}.json`;
    if (e.__fileBase !== expected) {
      add(`${e.__fileBase}: 文件名应与 id 一致（应为 ${expected}）`, `把文件重命名为 ${expected}`);
    }
  }

  // 3) features 里不能留 TODO
  for (const e of entries) {
    if ((e.features || []).some((f) => /TODO|待补/.test(f))) {
      add(`${e.__fileBase}: features 里还有 TODO`, '写成具体能力点，别留占位');
    }
  }

  // 4) local.path 必须真实存在
  for (const e of entries) {
    if (!e.local?.path) continue;
    const abs = path.resolve(repoRoot, e.local.path);
    if (!fs.existsSync(abs)) {
      add(`${e.__fileBase}: local.path 不存在（${e.local.path}）`, '把源码放进去，或改 local.path');
    }
  }

  // 4.5) 开源条目必须留下「核对过的日期」，逼着人去查证来源
  for (const e of entries) {
    if (!e.upstream) continue;
    const checked = e.upstream.checked_at;
    if (!checked || !/^\d{4}-\d{2}-\d{2}$/.test(checked)) {
      add(
        `${e.__fileBase}: upstream.checked_at 缺失或格式不对`,
        '填你核对过仓库/子目录有效时的日期，格式 YYYY-MM-DD',
      );
    }
  }

  // 4.6) 渠道优先级：cc-switch 能管的（MCP / Skill / Prompt）不许绕开它
  for (const e of entries) {
    if (!['mcp', 'skill', 'prompt'].includes(e.kind)) continue;
    if (e.managed_by === 'cc-switch') continue;
    if (!/cc-switch/i.test(String(e.notes || ''))) {
      add(
        `${e.__fileBase}: ${e.kind} 走了 ${e.managed_by}，绕过了 cc-switch`,
        'cc-switch 能管的资源一律优先 managed_by: "cc-switch"；确实绕不开，就在 notes 里写清 cc-switch 为什么不行',
      );
    }
  }

  // 5) vendor 里的孤儿工具
  const registered = new Set(
    entries.filter((e) => e.local?.path).map((e) => path.resolve(repoRoot, e.local.path)),
  );
  for (const dir of findToolDirs(vendorDir)) {
    if (!registered.has(path.resolve(dir))) {
      add(
        `vendor 里有工具没登记：${rel(dir)}`,
        `运行 ac add ${rel(dir)} --kind <skill|mcp|plugin>，补中文描述`,
      );
    }
  }

  // 6) README 是否由 ac readme 生成
  const readmePath = path.join(repoRoot, 'README.md');
  const expectedReadme = renderReadme(entries);
  const actualReadme = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';
  if (normalize(actualReadme) !== normalize(expectedReadme)) {
    add('README.md 与 catalog 不一致', '运行 ac readme 重新生成（不要手改）');
  }

  // 7) 关键文档
  for (const doc of ['AGENTS.md', 'docs/ADDING.md', 'docs/DESIGN.md']) {
    if (!fs.existsSync(path.join(repoRoot, doc))) add(`缺少 ${doc}`, '恢复该文件');
  }

  // 8) 仓库里不许有明文密钥（只报位置和长度，不回显）
  const repoHits = scanRepo();
  if (repoHits.length) {
    const { ignored } = partitionIgnored(repoHits.map((h) => rel(h.file)));
    for (const hit of repoHits) {
      const where = rel(hit.file);
      const what = `${where}:${hit.line} 疑似明文密钥（${hit.masked}）`;
      if (ignored.has(where)) {
        warnings.push(
          `${what} —— 已在 .gitignore 里，进不了提交；但请确认是否需要保留，别把整个目录打包分享`,
        );
      } else {
        add(
          what,
          '不要入库：catalog 里写 ${env:NAME}，值放 ~/.agent-collect/.env；历史提交里出现过就要轮换',
        );
      }
    }
  }

  return { problems, warnings };
}
