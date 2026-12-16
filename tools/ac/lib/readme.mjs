/** 从 catalog 生成 README，避免手写表格漂移。 */
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, catalogDir } from './paths.mjs';
import { loadCatalog } from './catalog.mjs';

const KIND_LABEL = { skill: 'Skill', mcp: 'MCP', plugin: '插件', prompt: '提示词' };
const APP_LABEL = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
  hermes: 'Hermes',
  pi: 'Pi',
  dsh: 'DSH',
  mcode: 'MiniMax Code',
  agy: 'Antigravity',
  grokbuild: 'Grok Build',
};

/** 这个工具装到哪些智能体上。 */
function agentsOf(e) {
  if (e.kind === 'plugin') return APP_LABEL[e.host] || e.host || '-';
  if (e.kind === 'mcp') {
    const apps = (e.apps || []).map((a) => APP_LABEL[a] || a);
    return apps.length ? apps.join(' / ') : '任意 MCP 客户端';
  }
  if (e.kind === 'skill') {
    const apps = (e.apps || []).map((a) => APP_LABEL[a] || a);
    return apps.length ? apps.join(' / ') : '所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等）';
  }
  return '所有 magpie 宿主';
}

/** 安装通道：谁负责执行。 */
function channelOf(e) {
  if (e.managed_by === 'agent-collect') return 'ac 直装';
  if (e.managed_by === 'manual') return '手动命令';
  if (e.kind === 'mcp') return 'magpie CLI';
  if (e.kind === 'skill') return 'magpie GUI';
  if (e.kind === 'plugin') return 'magpie 库页';
  return 'magpie';
}

function sourceOf(e) {
  if (e.upstream) {
    const url = e.upstream.url || `https://github.com/${e.upstream.repo}`;
    const sub = e.upstream.path ? `（\`${e.upstream.path}\`）` : '';
    return `[${e.upstream.repo}](${url})${sub}`;
  }
  if (e.web) return `[网站](${e.web.url})`;
  if (e.local) return '自研';
  return '-';
}

function toolTable(entries) {
  const rows = entries.map((e) => {
    const kind = e.kind === 'plugin' ? `插件 · ${APP_LABEL[e.host] || e.host}` : KIND_LABEL[e.kind];
    return `| [${e.name}](catalog/${e.__fileBase}) | ${kind} | ${agentsOf(e)} | ${channelOf(e)} | ${sourceOf(e)} | ${e.summary} |`;
  });
  return [
    '| 工具 | 类型 | 适用智能体 | 安装方式 | 来源 | 功能 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

function installMatrix(entries) {
  const rows = entries.map((e) => `| \`${e.id}\` | ${e.name} | ${channelOf(e)} | ${agentsOf(e)} |`);
  return ['| id | 工具 | 安装方式 | 装到 |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

export function renderReadme(entries = loadCatalog()) {
  return `# agent-collect

我的智能体工具清单：自研的留源码，开源的只记一条安装链接。
换电脑 → clone 本仓库 → \`ac install --all --apply\`，把 DSH / Claude Code / Codex / OpenCode 上的工具装回来。

- \`catalog/\` —— 一条一个 JSON：来源链接 + 中文说明 + 安装方式（唯一事实源）
- \`vendor/\` —— 自研源码，全量保留
- \`tools/ac/\` —— 零依赖安装器

> **改这个仓库前请先读 [AGENTS.md](AGENTS.md)。** 新增工具必须同步 \`catalog/\` 和本文件，改完跑 \`node tools/ac/ac.mjs verify\`——README 是 \`ac readme\` 生成的，手改会被判定为不一致。

## 工具清单

${toolTable(entries)}

三点说明：

- **适用智能体**指这个工具最终装进哪个客户端；MCP 和 Skill 可以被多个客户端共用，插件只能给对应宿主用。
- 这张表是「收录」，本机装没装用 \`ac status\` 看——安装状态跟机器绑定，写进 README 只会跨机过期。
- 「安装方式」决定谁执行：\`magpie\` 的装完能在它的 Library 里开关和更新（MCP 走 CLI，Skill / 库页插件走 GUI）；\`ac 直装\` 的是 magpie 管不了的（比如 DSH 插件）；\`手动命令\` 需要自己跑一条官方 CLI。
- **渠道优先级：能进 magpie 的一律先给 magpie。** 只有它看不见的（DSH 插件这类）才让 \`ac\` 直装，并在 \`notes\` 里写明原因。

## 安装

### 前置

| 需要 | 说明 |
| --- | --- |
| Node ≥ 20 | \`ac\` 用它跑；DSH 自带的 node 也行 |
| magpie | 管 MCP（CLI 直装）和 Skill / 库页插件（GUI）；没装不影响 DSH 插件，MCP 也可手动粘 JSON |
| DSH（可选） | 要装 DSH 插件的话，得先启动过一次，有 \`~/.dsh/profiles/<profile>\` |

### 全量安装

\`\`\`powershell
git clone git@github.com:sunpuyu/agent-collect.git
cd agent-collect

node tools/ac/ac.mjs doctor                  # 先看环境缺什么
node tools/ac/ac.mjs install --all --apply   # 全装
\`\`\`

不带 \`--apply\` 是干跑，只打印计划。装完按来源分三类收尾：

| 装的是什么 | 你还要做什么 |
| --- | --- |
| DSH 插件 | 无，重启 DSH 生效 |
| MCP | ac 已调 \`magpie library mcp add\` 写入，重启对应 agent 生效；密钥以 \`\${NAME}\` 引用透传，需设在系统环境变量 |
| Skill | magpie 没有 CLI add，按 \`~/.agent-collect/out/skills.md\` 在 Library › Skills 里从 GitHub / 本地添加并勾选 agent |
| 库页插件（如 billion-context） | 在 magpie Library 对应标签页开启，重启 agent |
| 手动命令 | 复制 \`~/.agent-collect/out/manual.md\` 里的命令执行 |

### 只装一个

\`\`\`powershell
node tools/ac/ac.mjs list                       # 看 id
node tools/ac/ac.mjs install ppt-master --apply # 装单个
node tools/ac/ac.mjs plan --all                 # 只看不装
node tools/ac/ac.mjs export --all               # 只生成导入文件，不改任何配置
\`\`\`

安装矩阵（id 可以直接用于 \`ac install <id>\`）：

${installMatrix(entries)}

## 新增一个工具

工具可能来自三个地方，处理方式不同。先判断来源：

| 来源 | catalog 里怎么记 | 代码放哪 | 典型 managed_by |
| --- | --- | --- | --- |
| GitHub 开源 | \`upstream\`: owner/repo + 子目录 + ref | **不入库**，只记链接 | \`magpie\` 或 \`manual\` |
| 自研 | \`local\`: vendor 下的相对路径 | 放 \`vendor/\` | \`agent-collect\`（插件）/ \`magpie\`（MCP、Skill） |
| 网站下载（非 Git） | \`web\`: 下载地址 + 可选 sha256 + 手动步骤 | 一般不入库 | \`manual\` |

### A. GitHub 上的开源工具

\`\`\`powershell
node tools/ac/ac.mjs add owner/repo --kind skill
\`\`\`

生成的 \`catalog/repo-name.json\` 需要你补三处：

1. \`summary\` 和 \`features\`：中文，写「它替你做什么」，不写实现原理；
2. \`upstream.path\`：仓库里的子目录（整个仓库就是工具就留空）；
3. \`install\`：Skill 用 \`magpie.resource: "skill"\`，MCP 用 \`"mcp"\`，需要官方 CLI 的写 \`manual\`。

\`\`\`json
{
  "id": "some-skill",
  "kind": "skill",
  "name": "Some Skill",
  "summary": "一句话说清它替你做什么（≤80 字）",
  "features": ["能力点 1", "能力点 2", "能力点 3"],
  "upstream": { "repo": "owner/repo", "url": "https://github.com/owner/repo", "ref": "main", "path": "skills/some-skill", "license": "MIT", "checked_at": "2026-12-10" },
  "managed_by": "magpie",
  "install": { "magpie": { "resource": "skill", "repo": "owner/repo", "directory": "skills/some-skill", "branch": "main" } },
  "notes": "体积、依赖、要不要 key"
}
\`\`\`

### B. 自研工具

1. 源码放进 \`vendor/<类型>/<名字>/\`（MCP 放 \`vendor/mcp/\`，DSH 插件放 \`vendor/plugins/dsh/\`）；
2. 生成骨架：
   \`\`\`powershell
   node tools/ac/ac.mjs add vendor/plugins/dsh/my-plugin --kind plugin --host dsh
   \`\`\`
3. 按类型补字段：
   - **DSH 插件**：\`managed_by: "agent-collect"\` + \`install.dsh\`（\`package\` 是包名，建议 \`@local/<id>\`）；
   - **MCP**：\`managed_by: "magpie"\` + \`server\`（路径用 \`\${repo}\`，密钥用 \`\${env:NAME}\`）；
   - **Skill**：放 \`vendor/skills/<名字>/\`，\`managed_by: "magpie"\`（GUI 从本地文件夹添加）。

\`\`\`json
{
  "id": "my-plugin",
  "kind": "plugin",
  "host": "dsh",
  "name": "My Plugin",
  "summary": "它替你在 DSH 里做什么",
  "local": { "path": "vendor/plugins/dsh/my-plugin" },
  "managed_by": "agent-collect",
  "install": { "dsh": { "package": "@local/my-plugin", "link": true, "bundles": true } }
}
\`\`\`

DSH 插件的安装原理：改 \`~/.dsh/profiles/<profile>/package.json\` 的 \`link:\` 依赖和 \`dsh.profile.bundles\`，再跑 pnpm install。\`ac install\` 会备份原文件，幂等。

### C. 网站下载的工具（没有 GitHub 仓库）

比如官网直接给 ZIP、厂商应用市场、或者只提供安装包的工具。这种没法用 \`owner/repo\` 表达，用 \`web\` 字段记来源，\`manual\` 写步骤，\`ac install\` 会把地址和步骤打印出来：

\`\`\`json
{
  "id": "vendor-tool",
  "kind": "plugin",
  "host": "claude",
  "name": "Vendor Tool",
  "summary": "这个工具解决什么问题",
  "web": { "url": "https://example.com/download/vendor-tool.zip", "sha256": "可选，校验下载完整性", "version": "1.2.3" },
  "managed_by": "manual",
  "install": { "manual": ["下载上面的 ZIP 并解压到 ~/.claude/plugins/vendor-tool", "重启 Claude Code"] },
  "notes": "闭源，站点可能改版，链接失效时用 ac doctor 会提示"
}
\`\`\`

如果这个网站产物是 npm / pip 包，也可以不写 \`web\`，直接把安装命令写进 \`install.manual\`（如 \`npm i -g some-cli\`）。

### 四条通用规则

1. **中文描述必填**：\`summary\` ≤80 字说清用途，\`features\` 3~5 条；\`ac\` 会拒绝留 TODO 的条目。
2. **密钥只写占位**：\`\${env:NAME}\`，真实值进 \`~/.agent-collect/.env\`（见下节）或系统环境变量，仓库里不出现任何 key。
3. **不确定就问**：仓库地址、包名、装到哪个宿主、功能描述，没核实清楚就不要填——先查（GitHub / npm / 本机配置），查不到就问人，别编。
4. **提交前自检**：\`ac list\`（能否解析）→ \`ac plan <id>\`（动作对不对）→ \`ac readme\` → \`ac verify\`（必须 0 problems）。

更细的步骤见 [docs/ADDING.md](docs/ADDING.md)。

## 命令速查

| 命令 | 作用 |
| --- | --- |
| \`ac list\` | 看清单：中文说明、谁管、装没装 |
| \`ac plan --all\` | 干跑，打印会执行的动作 |
| \`ac install <id>\` | 装单个（不带 \`--apply\` 只干跑） |
| \`ac install --all --apply\` | 全量安装 |
| \`ac export --all\` | 只生成导入文件（\`~/.agent-collect/out/\`），不改配置 |
| \`ac status\` | 清单 vs 本机对账 |
| \`ac doctor\` | 环境自检（Node、magpie、DSH profile、密钥、体积；还会比对已装配置里的 key 和 \`.env\` 是否一致） |
| \`ac verify\` | 校验 catalog / README / vendor 是否同步（**改完必跑**） |
| \`ac hooks install\` | 安装 pre-commit 钩子，提交前自动跑 verify |
| \`ac env\` | 看需要哪些密钥、当前从哪读到的 |
| \`ac env --init\` | 生成 \`~/.agent-collect/.env\` 模板 |
| \`ac readme\` | 重新生成本文件 |
| \`ac add <路径 \\| owner/repo>\` | 生成新条目骨架 |

把 \`node tools/ac/ac.mjs\` 简写成 \`ac\`：加个 PowerShell 别名或在仓库里 \`npm link\` 都行。

## 密钥

- 清单里只有 \`\${env:NAME}\`；真实值放 \`~/.agent-collect/.env\`（推荐，git 管不到）或系统环境变量。
- **密钥值由人填**：需要填 key 时，agent 只告诉你「填哪个变量、填哪个文件」，由你自己粘；agent 只在明确授权下搬运已有 key，且不读值、不打印、不进命令参数。
- 读取顺序：**系统环境变量 → \`~/.agent-collect/.env\` → 本机已有客户端配置**（最后一档是为了迁移时不用手抄）。
- 初始化：\`ac env --init\` 生成模板，再填值；\`ac env\` 可以随时看哪个变量还没配。
- **透传模式**：ac 把 \`\${env:NAME}\` 转成 magpie 的 \`\${NAME}\` 引用写进各 agent 配置，真实值由 agent 运行时从自己的环境解析。所以 key 必须存在于 agent 的运行环境（系统环境变量），ac 不取值、不把 key 放进命令参数。
- \`~/.agent-collect/out/mcp-servers.json\` 里 env 是 \`\${NAME}\` 引用，不含真实密钥，可放心留着手动粘贴；不再生成深链（magpie 无 MCP/Skill 深链）。
- \`ac verify\` 会扫描仓库和 \`out/\`：仓库里没被忽略的明文 key 直接判失败，已忽略的和 \`out/\` 里的只提醒。
- \`ac doctor\` 会比对**已装配置里的 key** 和 \`.env\` 里的是不是同一个（只比是否相同，不打印值）——换了 key 忘记重装时，这里会直接报出来；透传引用 \`\${NAME}\` 无法比对，会跳过。
- magpie 会把 MCP 的 env 写进各客户端配置；用 \`\${NAME}\` 引用时落盘的是引用而非明文，真实值只在 agent 运行环境里。

## 目录

\`\`\`
catalog/    一份 JSON = 一个可独立安装/卸载的工具
vendor/     自研源码
tools/ac/   安装器（零依赖）
docs/       DESIGN.md 设计说明；ADDING.md 新增条目速查
\`\`\`

设计取舍、magpie 能力边界、迁移过程见 [docs/DESIGN.md](docs/DESIGN.md)。
`;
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
