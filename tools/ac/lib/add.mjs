/** ac add：从本机路径或上游仓库生成条目骨架，中文描述留 TODO 等人补。 */
import fs from 'node:fs';
import path from 'node:path';
import { catalogDir, repoRoot } from './paths.mjs';

function slug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function looksLikeSkill(dir) {
  return fs.existsSync(path.join(dir, 'SKILL.md'));
}

function looksLikePlugin(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return Boolean(pkg.dsh || pkg.cordis || pkg.name);
  } catch {
    return false;
  }
}

export function buildSkeleton(target, { kind, host, repo }) {
  const isRepo = Boolean(repo) || /^[\w.-]+\/[\w.-]+$/.test(target);
  if (isRepo) {
    const full = repo || target;
    const name = full.split('/')[1];
    const id = slug(name);
    return {
      entry: {
        $schema: './_schema.json',
        id,
        kind,
        ...(kind === 'plugin' ? { host: host || 'claude' } : {}),
        name,
        summary: 'TODO 一句话说清它替你做什么（≤80 字）',
        features: ['TODO 能力点 1', 'TODO 能力点 2', 'TODO 能力点 3'],
        upstream: {
          repo: full,
          url: `https://github.com/${full}`,
          ref: 'main',
          path: '',
          license: '见上游 LICENSE',
          checked_at: new Date().toISOString().slice(0, 10),
        },
        managed_by: kind === 'mcp' || kind === 'skill' ? 'magpie' : 'manual',
        install:
          kind === 'skill'
            ? { magpie: { resource: 'skill', repo: full, branch: 'main' } }
            : kind === 'mcp'
              ? { magpie: { resource: 'mcp' } }
              : { manual: ['TODO 安装命令'] },
        tags: [],
        notes:
          kind === 'mcp' || kind === 'skill' || kind === 'prompt'
            ? 'TODO 写坑：体积、依赖、要不要 key'
            : 'TODO 写坑；并写清 magpie 为什么管不了（管得了就该走 magpie）',
      },
      id,
    };
  }

  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) throw new Error(`路径不存在：${abs}`);
  const name = path.basename(abs);
  const id = slug(name);
  const inRepo = abs.startsWith(repoRoot + path.sep);
  const detectedKind = kind || (looksLikeSkill(abs) ? 'skill' : looksLikePlugin(abs) ? 'plugin' : 'mcp');

  return {
    entry: {
      $schema: './_schema.json',
      id,
      kind: detectedKind,
      ...(detectedKind === 'plugin' ? { host: host || 'dsh' } : {}),
      name,
      summary: 'TODO 一句话说清它替你做什么（≤80 字）',
      features: ['TODO 能力点 1', 'TODO 能力点 2', 'TODO 能力点 3'],
      upstream: null,
      local: { path: inRepo ? path.relative(repoRoot, abs).split(path.sep).join('/') : `TODO 把源码放进 vendor/ 后填相对路径` },
      managed_by: detectedKind === 'plugin' ? 'agent-collect' : 'magpie',
      install:
        detectedKind === 'plugin'
          ? { dsh: { package: `@local/${id}`, link: true, bundles: true } }
          : detectedKind === 'skill'
            ? { magpie: { resource: 'skill', local: inRepo ? path.relative(repoRoot, abs).split(path.sep).join('/') : 'TODO 本机文件夹路径' } }
            : detectedKind === 'mcp'
              ? { magpie: { resource: 'mcp' } }
              : { manual: ['TODO 安装方式'] },
      tags: ['self-developed'],
      notes:
        detectedKind === 'plugin'
          ? 'TODO 写坑；并写清 magpie 为什么管不了（DSH 插件走 ac 直装）'
          : 'TODO 写坑：本机路径、依赖、要不要 key',
    },
    id,
  };
}

export function addEntry(target, opts) {
  const { entry, id } = buildSkeleton(target, opts);
  const file = path.join(catalogDir, `${id}.json`);
  if (fs.existsSync(file)) throw new Error(`条目已存在：${file}`);
  fs.mkdirSync(catalogDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(entry, null, 2) + '\n', 'utf8');
  return file;
}
