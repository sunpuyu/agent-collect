# agent-collect 重构设计：清单化的智能体工具仓库

> 状态：**已执行**（2026-12-10 清单化；2026-12-16 管理渠道由 cc-switch 迁移到 magpie）。`catalog/` / `vendor/` / `tools/ac` 已就位，开源副本已移出，本机 DSH 插件已改为指向本仓库。
> 适用：多台 Windows PC + Claude Code / Codex / OpenCode / DSH 等宿主，通过 **magpie** 统一管理。

---

## 1. 结论先行

把仓库从「**把工具整个搬进来的仓库**」改成「**只写清单、按需执行的仓库**」：

| | 现在 | 改成 |
| --- | --- | --- |
| 自研代码 | `mcp/`、`plugins/` 各一份 | 保留全部，挪到 `vendor/` |
| 开源项目 | 整仓复制进 `skills/` | 只写一条 JSON：`owner/repo` + 子目录 + ref + 中文简介 |
| 仓库体积 | 53 MB / 13,636 文件 | ≈ 1.7 MB / 约 60 文件 |
| 安装方式 | README 里手写步骤，人肉执行 | `ac install <id>` / `ac install --all` |
| 与 magpie 关系 | 无 | MCP、Skill、Instructions 交给 magpie；DSH 插件由 ac 补位 |
| 状态来源 | 无（仓库是死副本，会和本机漂移） | `catalog/` 声明 + `~/.agent-collect/state.json` 记录 |

三条设计原则：

1. **声明与执行分离**：仓库只声明「装什么、从哪来、装到哪」，不保存别人的代码；执行交给 magpie（能管的）和 `ac`（管不了的）。
2. **一个条目一个写入者**：`managed_by` 决定谁写配置，避免 magpie 和 ac 互相覆盖同一个 MCP 条目。
3. **一键可降级**：默认走 magpie（有 GUI、能日常开关和更新，MCP 还能 CLI 直装）；`--direct` 走 ac 直写，用于无 magpie 的机器和全新机器快速铺开。

---

## 2. 现状体检（测量值，不是估算）

```
工作区 53.3 MB / 13,636 文件
├─ skills/ppt-master        39.4 MB / 13,130 文件   ← 开源（hugohe3/ppt-master），全量复制
├─ skills/anthropics-skills  12.3 MB / 469 文件     ← 开源（anthropics/skills），全量复制
├─ mcp/xing-video-mcp         1.5 MB / 24 文件      ← 自研
└─ plugins/dsh/xing-video     0.1 MB / 13 文件      ← 自研
.git 25.6 MB（历史里同样是这些大目录）
```

自研部分只占 **1.6 MB**，**97% 的体积是两份开源副本**。

三个更隐蔽的问题（比体积更值得修）：

1. **仓库和本机实际安装已经脱节**。本机 DSH 里链的是
   `Documents/deepseek-harness/ai-video-made/plugins/xing-video`，
   MCP 的 `args` 也指向 `ai-video-made/mcp/xing-video-mcp`，
   而不是本仓库里的同名副本。也就是说本仓库目前只是「备份」，没有参与任何一次安装——两边会各自演化。
2. **`plugins/Understand-Anything` 是坏的**：git 索引里是 submodule（mode 160000），但没有 `.gitmodules`，`git status` 会报错，新机器 clone 下来是个空目录。
3. **密钥已经落到本机明文配置里**：`~/.dsh/profiles/desktop/cordis.patch.yml` 里有明文 `XING_VIDEO_API_KEY`。仓库没泄露，但这说明「安装动作」必须由工具来做，且必须规定密钥从环境注入。

顺带确认了管理渠道现状：早期用 cc-switch（v4.0.52）纳管 MCP/Skill；2026-12-16 起改用 **magpie**（本机 gateway v0.1.6631）。magpie 的 Library 用 `~/.config/magpie/library.json`（纯 JSON，可 review）记录 instructions / mcp / skills / applied，MCP 有 CLI（`magpie library mcp add`），Skill 只能 GUI 添加。DSH 的 Cordis 插件 magpie 不管，仍由 ac 直装。

---

## 3. 目标与非目标

**目标**

- 自研工具零丢失，且仍然是「源码在仓库里、改完立刻生效」的体验。
- 开源工具只留一条可解析的安装链接 + 3~5 行中文说明，能一眼判断要不要装。
- 新电脑 5 分钟内恢复：一条命令 + 少量确认点击。
- 支持单选安装、按类型批量、全量安装。
- 能用 magpie 管的交给 magpie；管不了的（DSH 插件）有明确且可执行的方案。
- 仓库可 diff、可 review、可回滚；密钥永不入库。

**非目标**

- 不做包管理器（不替代 npm/pnpm/pip），只做「智能体工具编排」。
- 不托管 magpie 的供应商（provider）/ API Key 配置——那是凭据，不是工具。
- 不追求完全零点击：magpie 的 Skill 添加天然要在 GUI 里确认一次，这是它的安全设计，不绕。

---

## 4. 总体架构

```
                     ┌──────────────────────────────┐
                     │  catalog/  (声明层, 进 git)   │
                     │  <id>.json 一条一个工具       │
                     └──────────────┬───────────────┘
                                    │ 读取 + 变量替换（本机路径 / 环境变量）
                     ┌──────────────▼───────────────┐
                     │  tools/ac  (执行层, 进 git)   │
                     │  plan / install / export ...  │
                     └───┬───────────┬───────────┬──┘
                         │           │           │
          managed_by=    │           │           │   managed_by=
          magpie         │           │           │   agent-collect
                         ▼           │           ▼
              ┌──────────────────┐   │   ┌──────────────────────────┐
              │ magpie           │   │   │ 直接写宿主配置           │
              │ MCP: CLI 直装    │   │   │ dsh cordis.patch.yml     │
              │ Skill: GUI 添加  │   │   │ dsh profile package.json │
              │ billion-context  │   │   └──────────────────────────┘
              │ 标签页开关       │   │
              └────────┬─────────┘   │
                       │             │
                       ▼             ▼
              ┌────────────────────────────────────────────────┐
              │ 本机：~/.claude  ~/.codex  ~/.dsh  ~/.config/magpie │
              └────────────────────────────────────────────────┘
                       ▲
              ┌────────┴─────────┐
              │ ~/.agent-collect │  state.json（装了什么）+ cache/（第三方检出）
              └──────────────────┘
```

- **`catalog/`** 是唯一事实源，纯文本，可 review。
- **`tools/ac/`** 是唯一执行者，零第三方依赖，clone 完直接 `node` 能跑。
- **`~/.agent-collect/`** 放机器相关的东西：安装记录、第三方仓库检出缓存。不进球。
- **`vendor/`** 只放自研代码。

---

## 5. 新目录结构

```
agent-collect/
├─ README.md                  # 从 catalog 生成（ac readme），不手写表格
├─ catalog/                   # ★ 清单：一条一个 JSON
│  ├─ _schema.json            #   JSON Schema（下划线开头，ac 跳过）
│  ├─ anthropic-docs-skills.json
│  ├─ ppt-master.json
│  ├─ understand-anything.json
│  ├─ dsh-xing-video.json
│  └─ xing-video-mcp.json
├─ vendor/                    # ★ 自研源码，全量保留
│  ├─ mcp/xing-video-mcp/
│  └─ plugins/dsh/xing-video/
├─ tools/ac/                  # ★ 安装器（Node ≥ 20，零依赖）
│  ├─ ac.mjs
│  └─ lib/{catalog,magpie,direct,dsh,state,doctor,verify,readme}.mjs
├─ docs/
│  ├─ DESIGN.md               # 本文件
│  ├─ ADDING.md               # 新增条目的 5 步速查
│  └─ patches/                # ★ 上游开源仓库的改动补丁（不 fork、不入库上游源码）
├─ .env.example               # 需要的密钥名（不填值）
└─ .gitignore
```

对比现在的 `skills/ + mcp/ + plugins/`：目录含义从「内容分类」变成「角色分类」——`catalog/` 说是什么、`vendor/` 放自己的代码、`tools/` 干活。

---

## 6. 清单格式（核心）

一条 = 一个可独立安装/卸载的单位。字段全集中在一个 JSON 里，人眼可读，编辑器有 `$schema` 补全。

### 6.1 通用字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` | ✅ | 全局唯一、小写连字符；跨宿主带前缀（`dsh-xing-video`） |
| `kind` | ✅ | `skill` / `mcp` / `plugin` / `prompt` |
| `host` | | 插件必填：`dsh` / `claude` / `any` … |
| `name` | ✅ | 展示名 |
| `summary` | ✅ | **一句话中文功能说明**（≤80 字），进 README 表格 |
| `features` | | **3~5 条中文功能点**，动词开头 |
| `upstream` | | 开源来源：`repo` / `ref` / `path` / `license` / `checked_at`；自研写 `null` |
| `local` | | 自研代码位置（相对仓库根） |
| `web` | | 非 Git 来源：`url` + 可选 `sha256`/`version`；三选一，且 `managed_by` 必须是 `manual` |
| `managed_by` | ✅ | `magpie` / `agent-collect` / `manual` |
| `install` | ✅ | 安装通道，见 §8 |
| `requires` | | `bins` / `env` / `python` / `post_install` |
| `apps` | | 希望启用的客户端；ac 只对已安装的生效 |
| `notes` | | 坑和前置条件（这里写长句，`summary` 写短句） |

### 6.2 三个真实样例

**开源 skill（只记链接）** — `catalog/ppt-master.json`：

```json
{
  "id": "ppt-master",
  "kind": "skill",
  "name": "PPT Master",
  "summary": "把文档、网页、PDF 转成能在 PowerPoint 里继续编辑的原生 PPTX。",
  "features": ["输入可以是 DOCX / PDF / 网页 / Markdown", "产出原生可编辑 PPTX", "自带模板库与 SVG 转 PPT 脚本"],
  "upstream": { "repo": "hugohe3/ppt-master", "ref": "main", "path": "skills/ppt-master", "license": "MIT" },
  "managed_by": "magpie",
  "install": { "magpie": { "resource": "skill", "repo": "hugohe3/ppt-master", "directory": "skills/ppt-master" } },
  "notes": "上游整仓约 40MB，本仓库不再收录副本。Skill 只能在 magpie GUI 添加。"
}
```

信息量完全等价于「那个 39MB 的目录」：换台电脑，`owner/repo` + `skills/ppt-master` 就能拿回同一份内容，而且是**最新**的。

**自研 MCP** — `catalog/xing-video-mcp.json`（密钥用占位符，安装时才转成引用）：

```json
{
  "id": "xing-video-mcp",
  "kind": "mcp",
  "local": { "path": "vendor/mcp/xing-video-mcp" },
  "server": {
    "name": "xing-video", "type": "stdio", "command": "node",
    "args": ["${repo}/vendor/mcp/xing-video-mcp/dist/index.mjs"],
    "env": { "XING_VIDEO_API_KEY": "${env:XING_VIDEO_API_KEY}" }
  },
  "apps": ["claude", "codex", "opencode", "dsh"],
  "managed_by": "magpie",
  "install": { "magpie": { "resource": "mcp" } }
}
```

`${repo}` 在安装时替换成仓库绝对路径；`${env:NAME}` 转成 magpie 的 `${NAME}` 引用透传（**不取真实值**），由 magpie 写进各 agent 配置、agent 运行时从自己的环境解析。**清单里永远没有密钥**。

**magpie 管不了的 DSH 插件** — `catalog/dsh-xing-video.json`：

```json
{
  "id": "dsh-xing-video",
  "kind": "plugin",
  "host": "dsh",
  "local": { "path": "vendor/plugins/dsh/xing-video" },
  "managed_by": "agent-collect",
  "install": {
    "dsh": { "package": "@local/dsh-xing-video", "link": true, "bundles": true, "profile": "desktop" }
  }
}
```

`managed_by: "agent-collect"` 就是「magpie 管不了，ac 必须自己上」的显式标记。语义上它和执行文件一样重要：

- `magpie`：出现在 magpie 的 Library（MCP / Skills / Instructions / billion-context）里，日常开关和更新都在那边做；MCP 还能由 ac 调 CLI 直装；
- `agent-collect`：magpie 完全看不见，只有 `ac` 能装/卸；
- `manual`：需要人工命令（如 Claude 插件 marketplace），`ac` 只打印并复制命令。

**优先级**：能进 magpie 的一律先给 magpie（MCP / Skill / Instructions / billion-context），`agent-collect` 只是补位，只接 magpie 看不见的 DSH 插件那类。理由很实际——magpie 管的东西能在 Library 里开关、更新、跨客户端共用；`ac` 直装的东西只能靠本仓库，换台没装 ac 的机器就断了。所以走 `agent-collect` / `manual` 的条目，`notes` 里必须写清「magpie 为什么不行」，`verify` 会查。

### 6.3 中文描述的写法约定

用户要求「开源的项目要用中文简单描述一下插件的功能」，所以 `summary` / `features` 是**必填项**，`ac` 在 `add` 新条目时会强制留 TODO 并拒绝提交空描述。约定：

- `summary` 说**它替你做什么**，不说它是什么实现（「把网页转成可编辑 PPT」，不是「基于 Python 的 PPT 生成工具」）。
- `features` 3 条起步，每条一个能力，控制在 20 字内。
- `notes` 写坑：体积、依赖、是否需要 key、和哪个条目功能重叠。

---

## 7. 能力矩阵：谁能被 magpie 管

这张表是整个设计的依据。已按本机 magpie gateway v0.1.6631 + 官方 docs/library 核对：

| 资源 | magpie | 证据 | 管不了时的方案 |
| --- | --- | --- | --- |
| MCP server | ✅ CLI 直装 + Library 开关，每个 agent 一列 | `magpie library mcp add <name> <url\|command args…> [agents=…] [env=K=V…]`；library.json `mcp[]` | ac 调 CLI；无 magpie 时 `--direct` 写配置 |
| Skill | ✅ 主副本 + 软链/复制，GitHub 更新检测 | Library › Skills（GitHub/git/本地/市场）；`magpie library skill update`；**无 CLI add** | GUI 添加；`--direct` clone 到 `~/.agents/skills` |
| Instructions（提示词） | ✅ 共享指令集 + 每 agent 附加 | `magpie library instructions set/agents/extra` | 不入库（属于偏好） |
| billion-context | ✅ Library 标签页按 agent 开关，代跑安装器 + provider 指向 bili 路由 | Library › billion-context（GUI，无 CLI 子命令） | `manual`：npm + bili 命令 |
| Claude Code 插件 / Pi 包 | ✅ `magpie library plugin import` | Library › Claude plugins | 非 magpie 来源走 `manual` |
| **DSH 插件（Cordis bundle）** | ❌ | 只能改 `~/.dsh/profiles/*/package.json` + pnpm | **ac 自己写**（本设计的关键补位） |
| 供应商 / API Key | ✅（凭据，不入库） | magpie provider / `magpie://import` 深链仅用于 provider | 不入库 |

> DSH 的 MCP 是以「配置型 bundle」形式插进 `cordis.patch.yml` 的，magpie 可以把 MCP server 写给 DSH（非 SSE）；但 **magpie 管 DSH 的 MCP、不管 DSH 的 Cordis 插件**，两者别混。DSH 的 Skill 走共享目录 `~/.agents/skills`（多工具共读），magpie 的 skill 目标表不含 DSH 专列。

magpie **没有 MCP/Skill 深链**（`magpie://import` 只用于 provider）。MCP 用 CLI 直装，Skill 用 GUI 添加——这是与 cc-switch 时代最大的机制差异，`ac` 不再生成 `deeplinks.*`。

---

## 8. 三条安装通道

### 8.1 `magpie`：日常与批量（推荐）

**单个 MCP —— ac 调 CLI 直装**

```
magpie library mcp add xing-video agents=claude,codex,opencode,dsh env=XING_VIDEO_API_KEY=${XING_VIDEO_API_KEY} -- node <repo>/vendor/mcp/xing-video-mcp/dist/index.mjs
```

`ac install <mcp-id> --apply` 直接跑这条命令（magpie 写各 agent 配置）；`ac plan` 干跑打印它。`ac` 负责把 `${repo}` 换成真实路径、把 `${env:X}` 换成 magpie 的 `${X}` 引用——**真实密钥不进命令参数、不打印**，由 agent 运行时从环境解析。URL 型 server 用 `header=K=V`。同名 server 已存在时 magpie 会更新它（`ac plan` 会探测并提醒）。

**批量 MCP —— 一份 JSON 备用**

`ac export` 产出 `~/.agent-collect/out/mcp-servers.json`（env 是 `${NAME}` 引用，不含真实密钥），形状是通用 `mcpServers`：

```json
{ "mcpServers": { "xing-video": { "command": "node", "args": ["D:/…/dist/index.mjs"], "env": { "XING_VIDEO_API_KEY": "${XING_VIDEO_API_KEY}" } } } }
```

无 magpie CLI 时可照着它在 GUI 添加，或 `--direct` 直写。批量安装时 ac 逐条调 `magpie library mcp add`。

**Skill —— 只能 GUI 添加**

magpie 的 Skill 没有 CLI add。`ac` 对 skill 的输出是：GUI 步骤（Library › Skills → Add from GitHub `owner/repo` 子目录 分支）+ 一份待装清单（`out/skills.md`）+ 一句「勾选目标 agent 并安装」。装完可用 `magpie library skill update` 检查更新。这是 magpie 的安全设计，不绕。

**billion-context —— Library 标签页开关**

`catalog/billion-context.json` 走 `managed_by: magpie`、`install.magpie.resource: "billion-context"`。ac 输出 GUI 步骤：Library › billion-context 标签页 → 为目标 agent 开启（先在 Agents 页选好 magpie 模型）→ 重启 agent。magpie 代跑安装器并把 provider 指向 bili 路由，关闭时还原。无 CLI 子命令，ac 不代跑。

### 8.2 `agent-collect`：magpie 覆盖不到的部分

**DSH 插件**（已在本机验证过的机制）：

1. 读 `~/.dsh/profiles/desktop/package.json`；
2. 写入 `"@local/dsh-xing-video": "link:<repo>/vendor/plugins/dsh/xing-video"`；
3. 把包名追加到 `dsh.profile.bundles`；
4. 用 profile 里记录的 pnpm 路径执行 `pnpm install`（`nodeLinker: hoisted`）；
5. 重启 DSH 生效。

`link:` 有个副作用：仓库挪位置就断。所以 `ac doctor` 会比对「link 目标路径 vs 当前仓库路径」，不一致就提示重跑；想彻底稳定可以 `--copy`，把插件复制进 profile 目录（代价是改代码要重新 copy）。

**自研 skill**（如果以后有）：软链或复制到 `~/.agents/skills/<name>`（多工具共读的共享 skill 目录；`~/.dsh/skills` 是 DSH 用户级）。

### 8.3 `manual`：只给命令，不代跑

Claude 插件这类需要官方 CLI 且带交互确认的，条目不假装能自动化：

```json
"install": { "manual": ["claude plugin marketplace add Egonex-AI/Understand-Anything", "claude plugin install understand-anything"] }
```

`ac install` 会把命令打印出来并复制到剪贴板，装完让你确认，然后才写进 state。

---

## 9. `ac` 命令设计

```
ac list     [--kind mcp|skill|plugin] [--managed magpie|agent-collect|manual] [--installed] [--json]
ac plan     [ids…] [--all]                  # 干跑：打印将执行的动作
ac install  [ids…] [--all] [--apply] [--direct] [--yes] [--apps claude,codex,dsh]
ac remove   [ids…] [--apply]                # 只删自己装的
ac export   [--all] [--out dist]            # 产出 mcp-servers.json / skills.md / repos.md
ac doctor                                   # 环境自检：node、git、magpie、宿主目录、密钥、路径漂移
ac status                                   # 清单 vs 本机，标出「装了没记」和「记了没装」
ac add      <path|owner/repo> [--kind …]     # 反收录：生成条目骨架 + 中文描述 TODO
ac readme                                   # 从 catalog 生成 README 收录表
ac verify                                   # 校验清单 / README / vendor 同步（提交前必跑）
```

关键约定：

- **默认干跑**。不带 `--apply` 只打印动作，防止误装。
- **输出中文**，一屏内看见每条的三个信息：这是什么（中文一句话）、谁管（magpie / ac / 手动）、要做什么。
- `--json` 给脚本用。

`ac plan` 的典型输出：

```
将安装 5 条（3 条经 magpie，2 条由 ac 直接处理）

  [magpie] xing-video-mcp      需要 XING_VIDEO_API_KEY（以 ${…} 引用透传）→ magpie library mcp add
  [magpie] ppt-master          GUI 添加仓库 hugohe3/ppt-master → 装 skills/ppt-master
  [magpie] billion-context     Library › billion-context 标签页为 claude/codex/dsh 开启
  [ac]     dsh-xing-video      link → ~/.dsh/profiles/desktop + pnpm install（约 20s）
  [manual] understand-anything 需执行 2 条 claude 命令
```

`ac status` 的价值在「双向对账」：本机装了但清单没记（说明你该 `ac add`），清单记了但本机没有（换机后待装）。MCP/Skill 的对账读 magpie `library.json` 的 `mcp[]`/`skills` 名字。

---

## 10. 新电脑恢复流程

```powershell
git clone git@github.com:sunpuyu/agent-collect.git
cd agent-collect
node tools/ac/ac.mjs doctor          # 自检，缺什么都列出来
node tools/ac/ac.mjs install --all --apply
```

`--apply` 之后按宿主分成几堆结果：

| 结果 | 需要你做什么 |
| --- | --- |
| DSH 插件 | 无，已 link + pnpm install，重启 DSH 生效 |
| 自研 MCP | 无，ac 已调 `magpie library mcp add` 写入；确认 key 在 agent 运行环境里 |
| 开源 skill | 照 `out/skills.md` 在 magpie Library › Skills 添加仓库 → 勾选 agent 安装 |
| billion-context | 在 magpie Library › billion-context 标签页为目标 agent 开启 |
| 开源 Claude 插件 | 复制 `ac` 打印的命令执行 |

进阶：`ac install --all --apply --direct` 完全不走 magpie，直接写各客户端配置和 `~/.agents/skills`，一条命令铺完。代价是 magpie Library 里暂时看不见这些条目——之后在 magpie 里用 `library skill take-over` / MCP「从应用导入」纳管。

**推荐用法**：新机用 magpie CLI（MCP）+ GUI（Skill）铺开；日常开关、更新、加新工具全在 magpie Library 里做；只有清单变更和新机才动 `ac`。

---

## 11. 密钥与安全

| 规则 | 做法 |
| --- | --- |
| 密钥不入库 | 清单里只写 `${env:XING_VIDEO_API_KEY}`；`.env.example` 只列名 |
| 安装时转引用 | `${env:NAME}` → magpie `${NAME}` 引用透传，**不取真实值、不进命令参数、不打印** |
| 运行时解析 | key 需存在于 agent 的运行环境（系统环境变量 / `~/.agent-collect/.env` 供 ac 自检提醒） |
| 生成物不入库 | `out/`、`state.json` 全在 gitignore；`mcp-servers.json` 里 env 是 `${NAME}` 引用，不含真实密钥 |
| magpie 备份安全 | magpie 的自动备份默认不含 API key（与 cc-switch 把 env 明文存 sqlite 不同），无需额外清洗 |
| 泄露处置 | 现有 `cordis.patch.yml` 里若有明文 key，建议轮换一次并改成引用环境变量 |

另外 `ac verify` 会扫明文密钥：仓库里没被 `.gitignore` 忽略的直接判失败，已忽略的（如本机 `.env`）只提醒；`~/.agent-collect/out` 里的同样只提醒。magpie 无 MCP/Skill 深链，不再生成 `deeplinks.*`。

---

## 12. 迁移步骤（确认后执行）

> 以下是 2026-12-10 清单化重构时的历史步骤，保留作记录；管理渠道 cc-switch→magpie 的迁移见 §16。

```powershell
# 0) 先提交当前 catalog/ 提案
git add catalog docs .gitignore
git commit -m "docs: 清单化重构设计 + catalog 样例"

# 1) 删掉开源副本（内容已由 catalog 记录）
git rm -r skills/ppt-master skills/anthropics-skills
git rm --cached plugins/Understand-Anything        # 坏的 submodule 指针
Remove-Item -Recurse -Force plugins/Understand-Anything
Remove-Item -Recurse -Force skills                  # 只剩空目录

# 2) 自研代码搬到 vendor/
git mv mcp vendor/mcp
git mv plugins vendor/plugins

# 3) 提交结构变更
git add -A
git commit -m "refactor: 开源条目改为清单引用，自研代码归入 vendor/"

# 4) 历史瘦身（关键：不重写历史，clone 下来还是 25MB）
pip install git-filter-repo
git filter-repo --invert-paths --path skills/ppt-master --path skills/anthropics-skills
git remote add origin git@github.com:sunpuyu/agent-collect.git
git push --force --all
git push --force --tags

# 5) 本机回收
git gc --prune=now --aggressive
```

结果预期：工作区 ≈ 1.7 MB、`.git` ≈ 1~2 MB、clone 秒级。

**历史的取舍**：`filter-repo` 保留除那两个目录外的全部提交；如果你不在乎历史，更省事的做法是
`git checkout --orphan clean && git add -A && git commit -m "v2: catalog 结构" && git branch -M main && git push -f`。
个人备份仓库，我倾向后者——历史里只有「收录了哪些开源项目」这点信息，而 catalog 本身就是更好的记录。

**注意**：`filter-repo` 会移除 `origin` 远端配置，第 4 步的 `git remote add` 是必需的；force push 后 GitHub 上的旧对象不会立刻回收，但不影响 clone 体积。

---

## 13. 维护约定

1. **新增工具**：`ac add <本机路径或 owner/repo>` → 填中文 `summary` / `features` → `ac verify` 自检 → 提交。
2. **上游更新**：magpie 自己按 GitHub 检测 skill 更新（`library skill update` / `auto-update`）；`ac` 只负责 `checked_at` 的复核提醒（`ac doctor` 里报「超过 180 天未核对」）。
3. **README 不手写**：`ac readme` 生成，CI 里跑一次 `ac readme --check` 防止漂移。
4. **体积红线**：单个条目入库体积 > 200KB 就拒绝（`ac doctor` 检查 `vendor/` 与 `catalog/`），开源内容一律链接。
5. **命名**：跨宿主条目带宿主前缀；`id` 与 `server.name` 区分开（前者是仓库内标识，后者是写进客户端配置的键名）。

---

## 14. 风险与待验证

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| magpie CLI 语法随版本变化 | `mcp add` 参数失效 | `ac doctor` 读 gateway.json 版本；`mcpAddArgv` 按 v0.1.6631 语法（`-- command args`、`agents=`/`env=`） |
| 同名 MCP 已存在 | 配置被 magpie 更新 | `ac plan` 探测客户端配置并提醒「ac 会经 magpie 更新它」 |
| DSH 插件必须 `link:` 仓库 | 仓库移动即失效 | `ac doctor` 比对路径并提示；需要稳定时 `--copy` |
| key 不在 agent 运行环境 | MCP 启动失败 | `${NAME}` 引用透传，`ac plan` 提醒把 key 放进系统环境变量 |
| 双写冲突 | 同一 MCP 被两边各写一份 | `managed_by` 单写入者 + `ac doctor` 检查 |
| 上游删库/改路径 | 条目失效 | `ac update` 用 `git ls-remote` 探活，失败标记 `deprecated` |
| 上游仓库巨大（ppt-master 40MB） | 首次安装慢 | `--direct` 用 `git clone --depth 1 --filter=blob:none --sparse` 只取子目录 |

仍未验证（不影响主链路）：magpie 把 MCP 写给 DSH 的具体 bundle 行格式；DSH 是否读 magpie 同步到 `~/.agents/skills` 的 skill。

---

## 15. 实施路线

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| v0（半天） | 迁移目录 + 落地 5 条清单 + `ac list / plan` 只读命令 | 仓库瘦到 1.7MB，能看懂清单 |
| v1（1~2 天） | `ac install`（magpie CLI + DSH 插件直装）+ `export` + `doctor` | 新机一条命令恢复 |
| v2 | `--direct` 全自动通道、`ac add` 反收录、`ac readme` 生成 | 脱离 GUI 也能铺，双向对账 |
| v3（可选） | 读 `~/.config/magpie/library.json` 反向生成清单；`kind: prompt` → instructions | GUI 里加的也能被记录 |

---

## 16. 管理渠道迁移：cc-switch → magpie（2026-12-16）

**为什么换**：用户改用 magpie 统一管理各 agent 的 API / Skill / 插件。magpie 的 Library 用纯 JSON（`library.json`）而非 sqlite，可 review；MCP 有 CLI 能直装；billion-context 有专门标签页。

**改了什么**：

- `managed_by: "cc-switch"` → `"magpie"`；`install.cc_switch` → `install.magpie`（`resource: mcp/skill/instructions/billion-context`）。
- `tools/ac/lib/ccswitch.mjs`（深链生成）→ `tools/ac/lib/magpie.mjs`（CLI 直装 + GUI 步骤 + library.json 读取）。不再生成 `deeplinks.*`。
- MCP 安装行为升级：cc-switch 时代 ac 只生成深链由人确认；magpie 有 CLI，`ac install <mcp> --apply` 直接跑 `magpie library mcp add`（密钥以 `${NAME}` 引用透传，不取值）。Skill 仍 GUI 添加。
- `billion-context` 由 `manual` 改 `managed_by: magpie`（Library 标签页可代管）。
- `paths.mjs` / `doctor.mjs` / `status.mjs`：cc-switch DB 探测 → magpie 二进制 + `~/.config/magpie/library.json`。
- 删除 `tools/ac/scripts/scrub-cc-switch-backups.mjs`（magpie 备份默认不含 key，无清洗对象）。
- `AGENTS.md` / `docs/ADDING.md` / 本文件 / `catalog/*.json` notes / `vendor/mcp/xing-video-mcp/README.md` 全部改为 magpie 口径。

**本机数据迁移**：cc-switch 的 `~/.cc-switch/cc-switch.db`（sqlite）里的 MCP/Skill 需在 magpie 里重新纳管——MCP 用 `ac install --apply` 经 CLI 写入，Skill 用 `library skill take-over` 把 `~/.agents/skills` 已有的收进 Library。旧 cc-switch 数据不自动搬运（凭据不碰）。

---

## 附一：`ac readme` 生成的 README 长什么样

```markdown
# agent-collect

我的智能体工具清单：自研的留源码，开源的只记一条安装链接。
换电脑 → `node tools/ac/ac.mjs install --all --apply`。

| 工具 | 类型 | 谁管 | 说明 |
| --- | --- | --- | --- |
| Xing 视频工坊 | DSH 插件 | agent-collect | 在 DSH 里直接生成视频：5 个工具 + Web 面板 |
| Xing Video MCP | MCP | magpie | 星火视频模型的通用 MCP，任意客户端可调 |
| PPT Master | Skill | magpie | 把文档/网页/PDF 转成可编辑的原生 PPTX |
| Anthropic 文档技能包 | Skill | magpie | Word/PDF/PPT/Excel 的读写与校验（官方维护） |
| Understand Anything | Claude 插件 | manual | 扫描代码库生成可交互知识图谱 |
```

一张表说明四件事：**是什么、哪类、谁维护安装、干什么用**。没有 53MB。

---

## 附二：为什么不选另外三种方案

| 方案 | 否决理由 |
| --- | --- |
| 继续全量复制，用 `.gitignore` + 定期清 | 治标；两份副本必然漂移，换机还是要手工翻目录 |
| 把开源项目做成 git submodule | submodule 仍然要 clone 全量（ppt-master 一样 40MB），且新机忘 `--init` 就是空目录（本项目已经踩过这个坑）；也无法只取其中一个 skill 子目录 |
| 用 Git LFS 放大文件 | 不减少 clone 时间，还要额外服务；本质仍是保存副本 |
| 只靠 magpie 当事实源 | magpie 的 library.json 虽可 review，但它是本机执行态、不含「为什么收录/上游链接/中文简介」；DSH 插件它根本装不了。所以是「仓库声明 + magpie 执行」 |
