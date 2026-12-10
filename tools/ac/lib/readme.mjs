/** 从 catalog 生成 README，避免手写表格漂移。 */
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, catalogDir } from './paths.mjs';
import { loadCatalog } from './catalog.mjs';

const KIND_LABEL = { skill: 'Skill', mcp: 'MCP', plugin: '插件', prompt: '提示词' };
const MANAGER_LABEL = {
  'cc-switch': 'cc-switch',
  'agent-collect': 'agent-collect',
  manual: '手动',
};

export function renderReadme(entries = loadCatalog()) {
  const rows = entries.map((e) => {
    const kind = e.kind === 'plugin' ? `${KIND_LABEL.plugin}（${e.host}）` : KIND_LABEL[e.kind];
    const source = e.upstream ? `[${e.upstream.repo}](${e.upstream.url || `https://github.com/${e.upstream.repo}`})` : '自研';
    return [
      `[${e.name}](catalog/${e.__fileBase})`,
      kind,
      MANAGER_LABEL[e.managed_by] || e.managed_by,
      source,
      e.summary,
    ];
  });

  const header = [
    '# agent-collect',
    '',
    '我的智能体工具清单。自研的留源码，开源的只记一条安装链接——换电脑不用再到处翻目录。',
    '',
    '## 一键恢复',
    '',
    '```powershell',
    'git clone git@github.com:sunpuyu/agent-collect.git',
    'cd agent-collect',
    'node tools/ac/ac.mjs doctor            # 环境自检',
    'node tools/ac/ac.mjs install --all --apply   # 全部装好；cc-switch 弹窗确认一下',
    '```',
    '',
    '常用命令：',
    '',
    '| 命令 | 作用 |',
    '| --- | --- |',
    '| `ac list` | 看清单：中文说明、谁管、装没装 |',
    '| `ac plan --all` | 干跑，看会做什么 |',
    '| `ac install <id>` | 装单个 |',
    '| `ac install --all --apply` | 全装 |',
    '| `ac export` | 只生成导入文件，不动配置 |',
    '| `ac doctor` | 自检 |',
    '| `ac status` | 清单 vs 本机对账 |',
    '| `ac readme` | 重新生成本文件 |',
    '',
    '（把 `node tools/ac/ac.mjs` 简写成 `ac`：`npm link` 或加个别名都行。）',
    '',
    '## 收录清单',
    '',
    '| 工具 | 类型 | 谁管安装 | 来源 | 说明 |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.join(' | ')} |`),
    '',
    '「谁管安装」的含义：`cc-switch` = 装完出现在 cc-switch 的 MCP / Skills 面板里，日常开关和更新都在那边；`agent-collect` = cc-switch 管不了（比如 DSH 插件），只能由 `ac` 写；`手动` = 需要执行官方 CLI。',
    '',
    '## 目录约定',
    '',
    '```',
    'catalog/   一条一个 JSON：来源链接 + 中文说明 + 安装方式（唯一事实源）',
    'vendor/    自研源码，全量保留',
    'tools/ac/  安装器，零依赖',
    'docs/      设计与新增条目的说明',
    '```',
    '',
    '开源项目**不入库**，只记 `owner/repo` + 子目录 + ref。新增条目的流程见 [docs/ADDING.md](docs/ADDING.md)，整体设计见 [docs/DESIGN.md](docs/DESIGN.md)。',
    '',
    '## 安全',
    '',
    '- 清单里只有 `${env:NAME}` 占位符，密钥在 `~/.agent-collect/.env` 或系统环境变量里。',
    '- `~/.agent-collect/out/` 里的深链和 `mcp-servers.json` 含真实密钥，不要分享、不要提交。',
    '- cc-switch 会把 MCP 的 env 明文存在它自己的数据库和各客户端配置里，这是它的既有行为。',
    '',
  ];

  return header.join('\n');
}

export function writeReadme({ check = false } = {}) {
  const file = path.join(repoRoot, 'README.md');
  const next = renderReadme();
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (prev === next) return { changed: false, file };
  if (check) return { changed: true, file };
  fs.writeFileSync(file, next, 'utf8');
  return { changed: true, file };
}

export { catalogDir };
