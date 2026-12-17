# agent-collect

我的智能体工具清单：自研的留源码，开源的只记一条安装链接。
换电脑 → clone 本仓库 → `ac install --all --apply`，把 DSH / Claude Code / Codex / OpenCode 上的工具装回来。

- `catalog/` —— 一条一个 JSON：来源链接 + 中文说明 + 安装方式（唯一事实源）
- `vendor/` —— 自研源码，全量保留
- `tools/ac/` —— 零依赖安装器

> **改这个仓库前请先读 [AGENTS.md](AGENTS.md)。** 新增工具必须同步 `catalog/` 和本文件，改完跑 `node tools/ac/ac.mjs verify`——README 是 `ac readme` 生成的，手改会被判定为不一致。

## 工具清单

| 工具 | 类型 | 适用智能体 | 安装方式 | 来源 | 功能 |
| --- | --- | --- | --- | --- | --- |
| [MCP for Blender](catalog/mcp-for-blender.json) | MCP | Claude Code / Codex / DSH | magpie CLI | [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) | 让 AI 客户端直接操控 Blender 建模、打材质、渲染的 MCP 服务，需配合 Blender 插件使用。 |
| [Xing Video MCP](catalog/xing-video-mcp.json) | MCP | Claude Code / Codex | magpie CLI | 自研 | 星火视频模型的通用 MCP 服务，任意支持 MCP 的客户端都能调文生视频。 |
| [billion-context](catalog/billion-context.json) | 插件 · Claude Code | Claude Code | magpie 库页 | [ranxianglei/billion-context](https://github.com/ranxianglei/billion-context) | 把超长会话的上下文压成分层摘要，100K 窗口也能一个会话连跑数天。 |
| [DSH 高级提示词菜单](catalog/dsh-advanced-prompts.json) | 插件 · DSH | DSH | ac 直装 | 自研 | 输入 /role-prompts 或点 + 号弹出二级菜单，11 条角色化高级提示词任选一条填进输入框。 |
| [DSH-better-sidebar](catalog/dsh-better-sidebar.json) | 插件 · DSH | DSH | ac 直装 | [omdsh-dev/DSH-better-sidebar](https://github.com/omdsh-dev/DSH-better-sidebar) | 给 DSH 换上全能侧边栏工作台：文件与 Git 提交图、任务看板、侧边对话和底部终端一屏搞定。 |
| [DSH Context](catalog/dsh-context.json) | 插件 · DSH | DSH | ac 直装 | [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context) | 透视 DSH 的上下文组成与演进，看清 token 花在哪、窗口是怎么被撑满的。 |
| [DSH 免费搜索](catalog/dsh-free-search.json) | 插件 · DSH | DSH | ac 直装 | [DDDMUC/dsh-free-search](https://github.com/DDDMUC/dsh-free-search) | 给 DSH 换上免费的搜索后端：40 多个引擎免 key 可用，首选挂了自动换下一个。 |
| [DSH IM](catalog/dsh-im.json) | 插件 · DSH | DSH | ac 直装 | [xmanrui/dsh-im](https://github.com/xmanrui/dsh-im) | 把飞书、微信、企微、钉钉、QQ、Telegram、Slack 等 9 个渠道的机器人接进 DSH，在聊天里派活、看进度、收产物。 |
| [DSH Market](catalog/dsh-market.json) | 插件 · DSH | DSH | ac 直装 | [dsh-market/dsh-market](https://github.com/dsh-market/dsh-market) | DSH 应用内的可视化插件市场：浏览、搜索、一键装插件，还带安装前静态安全扫描。 |
| [DSH Mnemon](catalog/dsh-mnemon.json) | 插件 · DSH | DSH | ac 直装 | [omdsh-dev/dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon) | 给 DSH 装上分层记忆与可组合上下文：偏好常驻，长文档按需检索，技能还能自进化。 |
| [DSH Windows MCP](catalog/dsh-windows-mcp.json) | 插件 · DSH | DSH | ac 直装 | [helloHub1212/dsh-windows-mcp](https://github.com/helloHub1212/dsh-windows-mcp) | 让 DSH 看见屏幕并操作 Windows：截图、鼠标键盘、剪贴板、进程与注册表全接通。 |
| [Xing 视频工坊](catalog/dsh-xing-video.json) | 插件 · DSH | DSH | ac 直装 | 自研 | 在 DSH 里直接生成视频：聊天里的 5 个工具 + 独立 Web 面板 + 配套 skill。 |
| [TeleAgent 模型](catalog/opencode-teleagent-auth.json) | 插件 · any | any | magpie 库页 | [anbulang/opencode-teleagent-auth](https://github.com/anbulang/opencode-teleagent-auth) | 把 TeleAgent（天翼 AI）桌面端登录态接进 magpie：内置 5 个模型免 API key 直接用，带积分余额与每日签到。 |
| [Understand Anything](catalog/understand-anything.json) | 插件 · Claude Code | Claude Code | 手动命令 | [Egonex-AI/Understand-Anything](https://github.com/Egonex-AI/Understand-Anything) | 多智能体扫一遍代码库，生成可交互的知识图谱，用来快速读懂陌生项目。 |
| [Anthropic 官方文档技能包](catalog/anthropic-docs-skills.json) | Skill | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） | magpie GUI | [anthropics/skills](https://github.com/anthropics/skills)（`skills`） | Word / PDF / PPT / Excel 四类文档的读取、生成与校验，Anthropic 官方维护。 |
| [Diagram Design](catalog/diagram-design.json) | Skill | Codex / DSH | magpie GUI | [cathrynlavery/diagram-design](https://github.com/cathrynlavery/diagram-design)（`skills/diagram-design`） | 把架构、流程、数据模型等 54 类图做成自包含 HTML/SVG，带品牌化视觉规范。 |
| [domain-modeling](catalog/domain-modeling.json) | Skill | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） | magpie GUI | [mattpocock/skills](https://github.com/mattpocock/skills)（`skills/engineering/domain-modeling`） | 边设计边打磨领域模型：挑战术语，写下 GLOSSARY.md 与 ADR。 |
| [grill-me](catalog/grill-me.json) | Skill | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） | magpie GUI | [mattpocock/skills](https://github.com/mattpocock/skills)（`skills/productivity/grill-me`） | 连环追问，把计划或设计里的每个决策逼到明确，直到双方达成共识。 |
| [grill-with-docs](catalog/grill-with-docs.json) | Skill | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） | magpie GUI | [mattpocock/skills](https://github.com/mattpocock/skills)（`skills/engineering/grill-with-docs`） | 边追问边落文档：把方案问透，并同步产出 ADR 与术语表。 |
| [grilling](catalog/grilling.json) | Skill | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） | magpie GUI | [mattpocock/skills](https://github.com/mattpocock/skills)（`skills/productivity/grilling`） | 用设计树逐轮拷问方案：自己查事实，只让你做决策，直到没有隐含假设。 |
| [PPT Master](catalog/ppt-master.json) | Skill | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） | magpie GUI | [hugohe3/ppt-master](https://github.com/hugohe3/ppt-master)（`skills/ppt-master`） | 把文档、网页、PDF 转成能在 PowerPoint 里继续编辑的原生 PPTX。 |
| [pstack](catalog/pstack.json) | Skill | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） | magpie GUI | [backnotprop/pstack](https://github.com/backnotprop/pstack)（`skills`） | Poteto 的 Cursor 工程 skill 镜像包：poteto-mode 入口带 22 个 playbook，59 个 skill 打包收录 |

三点说明：

- **适用智能体**指这个工具最终装进哪个客户端；MCP 和 Skill 可以被多个客户端共用，插件只能给对应宿主用。
- 这张表是「收录」，本机装没装用 `ac status` 看——安装状态跟机器绑定，写进 README 只会跨机过期。
- 「安装方式」决定谁执行：`magpie` 的装完能在它的 Library 里开关和更新（MCP 走 CLI，Skill / 库页插件走 GUI）；`ac 直装` 的是 magpie 管不了的（比如 DSH 插件）；`手动命令` 需要自己跑一条官方 CLI。
- **渠道优先级：能进 magpie 的一律先给 magpie。** 只有它看不见的（DSH 插件这类）才让 `ac` 直装，并在 `notes` 里写明原因。

## 安装

### 前置

| 需要 | 说明 |
| --- | --- |
| Node ≥ 20 | `ac` 用它跑；DSH 自带的 node 也行 |
| magpie | 管 MCP（CLI 直装）和 Skill / 库页插件（GUI）；没装不影响 DSH 插件，MCP 也可手动粘 JSON |
| DSH（可选） | 要装 DSH 插件的话，得先启动过一次，有 `~/.dsh/profiles/<profile>` |

### 全量安装

```powershell
git clone git@github.com:sunpuyu/agent-collect.git
cd agent-collect

node tools/ac/ac.mjs doctor                  # 先看环境缺什么
node tools/ac/ac.mjs install --all --apply   # 全装
```

不带 `--apply` 是干跑，只打印计划。装完按来源分三类收尾：

| 装的是什么 | 你还要做什么 |
| --- | --- |
| DSH 插件 | 无，重启 DSH 生效 |
| MCP | ac 已调 `magpie library mcp add` 写入，重启对应 agent 生效；密钥以 `${NAME}` 引用透传，需设在系统环境变量 |
| Skill | magpie 没有 CLI add，按 `~/.agent-collect/out/skills.md` 在 Library › Skills 里从 GitHub / 本地添加并勾选 agent |
| 库页插件（如 billion-context） | 在 magpie Library 对应标签页开启，重启 agent |
| 手动命令 | 复制 `~/.agent-collect/out/manual.md` 里的命令执行 |

### 只装一个

```powershell
node tools/ac/ac.mjs list                       # 看 id
node tools/ac/ac.mjs install ppt-master --apply # 装单个
node tools/ac/ac.mjs plan --all                 # 只看不装
node tools/ac/ac.mjs export --all               # 只生成导入文件，不改任何配置
```

安装矩阵（id 可以直接用于 `ac install <id>`）：

| id | 工具 | 安装方式 | 装到 |
| --- | --- | --- | --- |
| `mcp-for-blender` | MCP for Blender | magpie CLI | Claude Code / Codex / DSH |
| `xing-video-mcp` | Xing Video MCP | magpie CLI | Claude Code / Codex |
| `billion-context` | billion-context | magpie 库页 | Claude Code |
| `dsh-advanced-prompts` | DSH 高级提示词菜单 | ac 直装 | DSH |
| `dsh-better-sidebar` | DSH-better-sidebar | ac 直装 | DSH |
| `dsh-context` | DSH Context | ac 直装 | DSH |
| `dsh-free-search` | DSH 免费搜索 | ac 直装 | DSH |
| `dsh-im` | DSH IM | ac 直装 | DSH |
| `dsh-market` | DSH Market | ac 直装 | DSH |
| `dsh-mnemon` | DSH Mnemon | ac 直装 | DSH |
| `dsh-windows-mcp` | DSH Windows MCP | ac 直装 | DSH |
| `dsh-xing-video` | Xing 视频工坊 | ac 直装 | DSH |
| `opencode-teleagent-auth` | TeleAgent 模型 | magpie 库页 | any |
| `understand-anything` | Understand Anything | 手动命令 | Claude Code |
| `anthropic-docs-skills` | Anthropic 官方文档技能包 | magpie GUI | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） |
| `diagram-design` | Diagram Design | magpie GUI | Codex / DSH |
| `domain-modeling` | domain-modeling | magpie GUI | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） |
| `grill-me` | grill-me | magpie GUI | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） |
| `grill-with-docs` | grill-with-docs | magpie GUI | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） |
| `grilling` | grilling | magpie GUI | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） |
| `ppt-master` | PPT Master | magpie GUI | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） |
| `pstack` | pstack | magpie GUI | 所有 magpie 宿主（Claude Code / Codex / OpenCode / DSH 等） |

## 新增一个工具

工具可能来自三个地方，处理方式不同。先判断来源：

| 来源 | catalog 里怎么记 | 代码放哪 | 典型 managed_by |
| --- | --- | --- | --- |
| GitHub 开源 | `upstream`: owner/repo + 子目录 + ref | **不入库**，只记链接 | `magpie` 或 `manual` |
| 自研 | `local`: vendor 下的相对路径 | 放 `vendor/` | `agent-collect`（插件）/ `magpie`（MCP、Skill） |
| 网站下载（非 Git） | `web`: 下载地址 + 可选 sha256 + 手动步骤 | 一般不入库 | `manual` |

### A. GitHub 上的开源工具

```powershell
node tools/ac/ac.mjs add owner/repo --kind skill
```

生成的 `catalog/repo-name.json` 需要你补三处：

1. `summary` 和 `features`：中文，写「它替你做什么」，不写实现原理；
2. `upstream.path`：仓库里的子目录（整个仓库就是工具就留空）；
3. `install`：Skill 用 `magpie.resource: "skill"`，MCP 用 `"mcp"`，需要官方 CLI 的写 `manual`。

```json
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
```

### B. 自研工具

1. 源码放进 `vendor/<类型>/<名字>/`（MCP 放 `vendor/mcp/`，DSH 插件放 `vendor/plugins/dsh/`）；
2. 生成骨架：
   ```powershell
   node tools/ac/ac.mjs add vendor/plugins/dsh/my-plugin --kind plugin --host dsh
   ```
3. 按类型补字段：
   - **DSH 插件**：`managed_by: "agent-collect"` + `install.dsh`（`package` 是包名，建议 `@local/<id>`）；
   - **MCP**：`managed_by: "magpie"` + `server`（路径用 `${repo}`，密钥用 `${env:NAME}`）；
   - **Skill**：放 `vendor/skills/<名字>/`，`managed_by: "magpie"`（GUI 从本地文件夹添加）。

```json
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
```

DSH 插件的安装原理：改 `~/.dsh/profiles/<profile>/package.json` 的 `link:` 依赖和 `dsh.profile.bundles`，再跑 pnpm install。`ac install` 会备份原文件，幂等。

### C. 网站下载的工具（没有 GitHub 仓库）

比如官网直接给 ZIP、厂商应用市场、或者只提供安装包的工具。这种没法用 `owner/repo` 表达，用 `web` 字段记来源，`manual` 写步骤，`ac install` 会把地址和步骤打印出来：

```json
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
```

如果这个网站产物是 npm / pip 包，也可以不写 `web`，直接把安装命令写进 `install.manual`（如 `npm i -g some-cli`）。

### 四条通用规则

1. **中文描述必填**：`summary` ≤80 字说清用途，`features` 3~5 条；`ac` 会拒绝留 TODO 的条目。
2. **密钥只写占位**：`${env:NAME}`，真实值进 `~/.agent-collect/.env`（见下节）或系统环境变量，仓库里不出现任何 key。
3. **不确定就问**：仓库地址、包名、装到哪个宿主、功能描述，没核实清楚就不要填——先查（GitHub / npm / 本机配置），查不到就问人，别编。
4. **提交前自检**：`ac list`（能否解析）→ `ac plan <id>`（动作对不对）→ `ac readme` → `ac verify`（必须 0 problems）。

更细的步骤见 [docs/ADDING.md](docs/ADDING.md)。

## 命令速查

| 命令 | 作用 |
| --- | --- |
| `ac list` | 看清单：中文说明、谁管、装没装 |
| `ac plan --all` | 干跑，打印会执行的动作 |
| `ac install <id>` | 装单个（不带 `--apply` 只干跑） |
| `ac install --all --apply` | 全量安装 |
| `ac export --all` | 只生成导入文件（`~/.agent-collect/out/`），不改配置 |
| `ac status` | 清单 vs 本机对账 |
| `ac doctor` | 环境自检（Node、magpie、DSH profile、密钥、体积；还会比对已装配置里的 key 和 `.env` 是否一致） |
| `ac verify` | 校验 catalog / README / vendor 是否同步（**改完必跑**） |
| `ac hooks install` | 安装 pre-commit 钩子，提交前自动跑 verify |
| `ac env` | 看需要哪些密钥、当前从哪读到的 |
| `ac env --init` | 生成 `~/.agent-collect/.env` 模板 |
| `ac readme` | 重新生成本文件 |
| `ac add <路径 \| owner/repo>` | 生成新条目骨架 |

把 `node tools/ac/ac.mjs` 简写成 `ac`：加个 PowerShell 别名或在仓库里 `npm link` 都行。

## 密钥

- 清单里只有 `${env:NAME}`；真实值放 `~/.agent-collect/.env`（推荐，git 管不到）或系统环境变量。
- **密钥值由人填**：需要填 key 时，agent 只告诉你「填哪个变量、填哪个文件」，由你自己粘；agent 只在明确授权下搬运已有 key，且不读值、不打印、不进命令参数。
- 读取顺序：**系统环境变量 → `~/.agent-collect/.env` → 本机已有客户端配置**（最后一档是为了迁移时不用手抄）。
- 初始化：`ac env --init` 生成模板，再填值；`ac env` 可以随时看哪个变量还没配。
- **透传模式**：ac 把 `${env:NAME}` 转成 magpie 的 `${NAME}` 引用写进各 agent 配置，真实值由 agent 运行时从自己的环境解析。所以 key 必须存在于 agent 的运行环境（系统环境变量），ac 不取值、不把 key 放进命令参数。
- `~/.agent-collect/out/mcp-servers.json` 里 env 是 `${NAME}` 引用，不含真实密钥，可放心留着手动粘贴；不再生成深链（magpie 无 MCP/Skill 深链）。
- `ac verify` 会扫描仓库和 `out/`：仓库里没被忽略的明文 key 直接判失败，已忽略的和 `out/` 里的只提醒。
- `ac doctor` 会比对**已装配置里的 key** 和 `.env` 里的是不是同一个（只比是否相同，不打印值）——换了 key 忘记重装时，这里会直接报出来；透传引用 `${NAME}` 无法比对，会跳过。
- magpie 会把 MCP 的 env 写进各客户端配置；用 `${NAME}` 引用时落盘的是引用而非明文，真实值只在 agent 运行环境里。

## 目录

```
catalog/    一份 JSON = 一个可独立安装/卸载的工具
vendor/     自研源码
tools/ac/   安装器（零依赖）
docs/       DESIGN.md 设计说明；ADDING.md 新增条目速查
```

设计取舍、magpie 能力边界、迁移过程见 [docs/DESIGN.md](docs/DESIGN.md)。
