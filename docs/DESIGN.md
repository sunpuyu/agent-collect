# agent-collect 重构设计：清单化的智能体工具仓库

> 状态：**已执行**（2026-12-10）。`catalog/` / `vendor/` / `tools/ac` 已就位，开源副本已移出，本机 DSH 插件已改为指向本仓库。
> 适用：多台 Windows PC + Claude Code / Codex / OpenCode / DSH 等宿主，通过 cc-switch 统一管理。

---

## 1. 结论先行

把仓库从「**把工具整个搬进来的仓库**」改成「**只写清单、按需执行的仓库**」：

| | 现在 | 改成 |
| --- | --- | --- |
| 自研代码 | `mcp/`、`plugins/` 各一份 | 保留全部，挪到 `vendor/` |
| 开源项目 | 整仓复制进 `skills/` | 只写一条 JSON：`owner/repo` + 子目录 + ref + 中文简介 |
| 仓库体积 | 53 MB / 13,636 文件 | ≈ 1.7 MB / 约 60 文件 |
| 安装方式 | README 里手写步骤，人肉执行 | `ac install <id>` / `ac install --all` |
| 与 cc-switch 关系 | 无 | MCP、Skill 交给 cc-switch；插件由 ac 补位 |
| 状态来源 | 无（仓库是死副本，会和本机漂移） | `catalog/` 声明 + `~/.agent-collect/state.json` 记录 |

三条设计原则：

1. **声明与执行分离**：仓库只声明「装什么、从哪来、装到哪」，不保存别人的代码；执行交给 cc-switch（能管的）和 `ac`（管不了的）。
2. **一个条目一个写入者**：`managed_by` 决定谁写配置，避免 cc-switch 和 ac 互相覆盖同一个 MCP 条目。
3. **一键可降级**：默认走 cc-switch（有 GUI、能日常开关和更新）；`--direct` 走 ac 直写，用于无 cc-switch 的机器和全新机器快速铺开。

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
3. **密钥已经落到本机明文配置里**：`~/.dsh/profiles/desktop/cordis.patch.yml` 和 cc-switch 的 `mcp_servers` 表里都有明文 `XING_VIDEO_API_KEY`。仓库没泄露，但这说明「安装动作」必须由工具来做，且必须规定密钥从环境注入。

顺带确认了 cc-switch 现状（v4.0.52）：`visibleApps.dsh = true`，MCP 面板已有 `xing-video-mcp` 且 DSH 列已开；Skills 目录 `~/.cc-switch/skills/` 还是空的——说明 Skills 这条线还没纳管。

---

## 3. 目标与非目标

**目标**

- 自研工具零丢失，且仍然是「源码在仓库里、改完立刻生效」的体验。
- 开源工具只留一条可解析的安装链接 + 3~5 行中文说明，能一眼判断要不要装。
- 新电脑 5 分钟内恢复：一条命令 + 少量确认点击。
- 支持单选安装、按类型批量、全量安装。
- 能用 cc-switch 管的交给 cc-switch；管不了的（DSH 插件）有明确且可执行的方案。
- 仓库可 diff、可 review、可回滚；密钥永不入库。

**非目标**

- 不做包管理器（不替代 npm/pnpm/pip），只做「智能体工具编排」。
- 不托管 cc-switch 的供应商（provider）/ API Key 配置——那是凭据，不是工具。
- 不追求完全零点击：cc-switch 的深链和仓库添加天然要一次确认，这是它的安全设计，不绕。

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
          cc-switch      │           │           │   agent-collect
                         ▼           │           ▼
              ┌──────────────────┐   │   ┌──────────────────────────┐
              │ cc-switch        │   │   │ 直接写宿主配置           │
              │ 深链 / 粘贴 JSON │   │   │ claude.json / config.toml│
              │ 技能仓库 + 软链  │   │   │ dsh cordis.patch.yml     │
              └────────┬─────────┘   │   │ dsh profile package.json │
                       │             │   └──────────────────────────┘
                       ▼             ▼
              ┌────────────────────────────────────────────┐
              │ 本机：~/.claude  ~/.codex  ~/.dsh  ~/.cc-switch │
              └────────────────────────────────────────────┘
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
│  └─ lib/{catalog,ccswitch,direct,dsh,state,doctor}.mjs
├─ docs/
│  ├─ DESIGN.md               # 本文件
│  └─ ADDING.md               # 新增条目的 5 步速查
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
| `managed_by` | ✅ | `cc-switch` / `agent-collect` / `manual` |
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
  "managed_by": "cc-switch",
  "install": { "cc_switch": { "resource": "skill", "repo": "hugohe3/ppt-master", "directory": "skills/ppt-master" } },
  "notes": "上游整仓约 40MB，本仓库不再收录副本。"
}
```

信息量完全等价于「那个 39MB 的目录」：换台电脑，`owner/repo` + `skills/ppt-master` 就能拿回同一份内容，而且是**最新**的。

**自研 MCP** — `catalog/xing-video-mcp.json`（密钥用占位符，安装时才注入）：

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
  "apps": ["claude", "codex", "opencode", "hermes", "pi", "dsh"],
  "managed_by": "cc-switch",
  "install": { "cc_switch": { "resource": "mcp" } }
}
```

`${repo}` 在安装时替换成仓库绝对路径；`${env:NAME}` 从环境或 `~/.agent-collect/.env` 读取。**清单里永远没有密钥**。

**cc-switch 管不了的 DSH 插件** — `catalog/dsh-xing-video.json`：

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

`managed_by: "agent-collect"` 就是「cc-switch 管不了，ac 必须自己上」的显式标记。语义上它和执行文件一样重要：

- `cc-switch`：出现在 cc-switch 的 MCP / Skills 面板里，日常开关和更新都在那边做；
- `agent-collect`：cc-switch 完全看不见，只有 `ac` 能装/卸；
- `manual`：需要人工命令（如 Claude 插件 marketplace），`ac` 只打印并复制命令。

**优先级**：能进 cc-switch 的一律先给 cc-switch（MCP / Skill / Prompt / 宿主本体），`agent-collect` 只是补位，只接 cc-switch 看不见的 DSH 插件那类。理由很实际——cc-switch 管的东西能在面板里开关、更新、跨客户端共用；`ac` 直装的东西只能靠本仓库，换台没装 ac 的机器就断了。所以走 `agent-collect` / `manual` 的条目，`notes` 里必须写清「cc-switch 为什么不行」，`verify` 会查。

### 6.3 中文描述的写法约定

用户要求「开源的项目要用中文简单描述一下插件的功能」，所以 `summary` / `features` 是**必填项**，`ac` 在 `add` 新条目时会强制留 TODO 并拒绝提交空描述。约定：

- `summary` 说**它替你做什么**，不说它是什么实现（「把网页转成可编辑 PPT」，不是「基于 Python 的 PPT 生成工具」）。
- `features` 3 条起步，每条一个能力，控制在 20 字内。
- `notes` 写坑：体积、依赖、是否需要 key、和哪个条目功能重叠。

---

## 7. 能力矩阵：谁能被 cc-switch 管

这张表是整个设计的依据。已按你机器上的 v4.0.52 核对：

| 资源 | cc-switch | 证据 | 管不了时的方案 |
| --- | --- | --- | --- |
| MCP server | ✅ 矩阵表，每个应用一列开关 | [MCP 文档](https://ccswitch.co/zh/docs/extensions-mcp.html)，本机 DB 有 `enabled_dsh` | 深链不行就粘贴 JSON；再不行 `--direct` 写配置 |
| Skill | ✅ 主副本 + 软链/复制，SHA-256 更新检测 | [Skills 文档](https://ccswitch.co/zh/docs/extensions-skills.html) | 直接 clone 到 `~/.dsh/skills` |
| 提示词 / 供应商 | ✅ | 深链 `resource=prompt/provider` | 不入库（属于凭据/偏好） |
| **DSH 插件（Cordis bundle）** | ❌ | 只能改 `~/.dsh/profiles/*/package.json` + pnpm | **ac 自己写**（本设计的关键补位） |
| Claude Code 插件 | ？ | 设置里有 `enableClaudePluginIntegration`，本机为 false | `manual`：`claude plugin marketplace add` |
| 宿主本体安装/升级 | ✅ | v4.0.22 起「应用」页可装/升级/卸载 | — |

> DSH 的 MCP 其实是以「配置型 bundle」形式插进 `cordis.patch.yml` 的（本机可见 `insert: - id: cc-switch-mcp-xing-video-mcp`），所以 **cc-switch 管 DSH 的 MCP、但不管 DSH 的插件**，两者别混。

cc-switch 支持的 MCP 深链参数：`resource=mcp&apps=claude,codex,...&config=<base64({"mcpServers":{...}})>`（[深链协议](https://ccswitch.co/zh/docs/faq-deeplink.html)）。`config` 里可以一次放多个 server，这是批量导入的关键。

---

## 8. 三条安装通道

### 8.1 `cc-switch`：日常与批量（推荐）

**单个 MCP —— 一键深链**

```
ccswitch://v1/import?resource=mcp&apps=claude,codex,opencode&config=<base64>
```

点开 → cc-switch 弹确认框 → 确认后自动写进所有勾选应用（含 DSH 列）。`ac` 负责把 `${repo}` 换成真实路径、把 `${env:X}` 换成真实密钥，再生成链接。

已核对 v4.0.52 源码（`src-tauri/src/deeplink/mcp.rs`）：

- `apps` 里 ✅ 接受 `dsh`，一次导入可同时写 DSH 和其他客户端；
- `config` 用 URL-safe Base64、可不带 `=`；
- **同 id 的服务器已存在时只合并应用开关、不覆盖 `server` 配置**——所以换路径必须先删掉那条再导入，`ac plan` 会检测到并提醒。

**批量 MCP —— 一份 JSON 粘贴**

`ac export` 产出 `~/.agent-collect/out/mcp-servers.json`，形状就是 cc-switch 认的：

```json
{ "mcpServers": { "xing-video": { "command": "node", "args": ["D:/…/dist/index.mjs"] } } }
```

打开 cc-switch → MCP → 添加 → 「粘贴配置」，一次全部列出来，同名可选跳过/覆盖，然后矩阵里勾应用。比 N 个深链舒服。

**Skill —— 深链只能「加仓库」**

```
ccswitch://v1/import?resource=skill&repo=hugohe3/ppt-master&directory=skills/ppt-master&branch=main
```

它只把仓库加进「发现」，还需要在 Skills 页点安装。所以 `ac` 对 skill 的输出是：深链（加仓库）+ 一份待装清单 + 一句「在 Skills → 发现 里勾选并安装」。这是 cc-switch 的安全设计，不绕。

**批量 Skill —— 用 cc-switch 自己的批量能力**

加完仓库后，Skills → 发现 → 勾选多个 → 批量安装；「已安装」页还支持批量启用/更新。这本来就是你想要的效果。

### 8.2 `agent-collect`：cc-switch 覆盖不到的部分

**DSH 插件**（已在本机验证过的机制）：

1. 读 `~/.dsh/profiles/desktop/package.json`；
2. 写入 `"@local/dsh-xing-video": "link:<repo>/vendor/plugins/dsh/xing-video"`；
3. 把包名追加到 `dsh.profile.bundles`；
4. 用 profile 里记录的 pnpm 路径执行 `pnpm install`（`nodeLinker: hoisted`）；
5. 重启 DSH 生效。

`link:` 有个副作用：仓库挪位置就断。所以 `ac doctor` 会比对「link 目标路径 vs 当前仓库路径」，不一致就提示重跑；想彻底稳定可以 `--copy`，把插件复制进 profile 目录（代价是改代码要重新 copy）。

**自研 skill**（如果以后有）：软链或复制到 `~/.dsh/skills/<name>`（DSH 的用户级 skill 目录，优先级 rank 400；`~/.agents/skills` 是 500）。

### 8.3 `manual`：只给命令，不代跑

Claude 插件这类需要官方 CLI 且带交互确认的，条目不假装能自动化：

```json
"install": { "manual": ["claude plugin marketplace add Egonex-AI/Understand-Anything", "claude plugin install understand-anything"] }
```

`ac install` 会把命令打印出来并复制到剪贴板，装完让你确认，然后才写进 state。

---

## 9. `ac` 命令设计

```
ac list     [--kind mcp|skill|plugin] [--managed cc-switch|agent-collect|manual] [--installed] [--json]
ac plan     [ids…] [--all]                  # 干跑：打印将执行的动作
ac install  [ids…] [--all] [--apply] [--direct] [--yes] [--apps claude,codex,dsh]
ac remove   [ids…] [--apply]                # 只删自己装的
ac export   [--all] [--out dist]            # 产出 mcp-servers.json / deeplinks.html / repos.md
ac doctor                                   # 环境自检：node、git、cc-switch、宿主目录、密钥、路径漂移
ac status                                   # 清单 vs 本机，标出「装了没记」和「记了没装」
ac add      <path|owner/repo> [--kind …]     # 反收录：生成条目骨架 + 中文描述 TODO
ac readme                                   # 从 catalog 生成 README 收录表
```

关键约定：

- **默认干跑**。不带 `--apply` 只打印动作，防止误装。
- **输出中文**，一屏内看见每条的三个信息：这是什么（中文一句话）、谁管（cc-switch / ac / 手动）、要做什么。
- `--json` 给脚本用。

`ac plan` 的典型输出：

```
将安装 5 条（3 条经 cc-switch，2 条由 ac 直接处理）

  [cc-switch] xing-video-mcp      需要 XING_VIDEO_API_KEY（已从环境读取）→ 生成 MCP 深链
  [cc-switch] ppt-master          添加仓库 hugohe3/ppt-master → 装 skills/ppt-master
  [cc-switch] anthropic-docs-skills  预置仓库 → 装 docx / pdf / pptx / xlsx
  [ac]        dsh-xing-video      link → ~/.dsh/profiles/desktop + pnpm install（约 20s）
  [manual]    understand-anything 需执行 2 条 claude 命令

提示：1 条 cc-switch 条目在导入后需手动打开 DSH 列（apps 参数对 dsh 的支持待实测）
```

`ac status` 的价值在「双向对账」：本机装了但清单没记（说明你该 `ac add`），清单记了但本机没有（换机后待装）。

---

## 10. 新电脑恢复流程

```powershell
git clone git@github.com:sunpuyu/agent-collect.git
cd agent-collect
node tools/ac/ac.mjs doctor          # 自检，缺什么都列出来
node tools/ac/ac.mjs install --all --apply
```

`--apply` 之后按宿主分成三堆结果：

| 结果 | 需要你做什么 |
| --- | --- |
| DSH 插件 | 无，已 link + pnpm install，重启 DSH 生效 |
| 自研 MCP | 打开生成的 `deeplinks.html` 点一下，cc-switch 里确认；或在 MCP 面板粘贴 `mcp-servers.json` |
| 开源 skill | 点深链加仓库 → Skills → 发现 → 勾选批量安装 |
| 开源 Claude 插件 | 复制 `ac` 打印的命令执行 |

进阶：`ac install --all --apply --direct` 完全不走 cc-switch，直接写各客户端配置和 `~/.dsh/skills`，一条命令铺完。代价是 cc-switch 面板里暂时看不见这些条目——之后在 cc-switch 里 MCP「从应用导入」、Skills「导入本机已有」各点一次就纳管了。

**推荐用法**：新机用 `--direct` 快速铺开 + 导入纳管；日常开关、更新、加新工具全在 cc-switch GUI 里做；只有清单变更和新机才动 `ac`。

---

## 11. 密钥与安全

| 规则 | 做法 |
| --- | --- |
| 密钥不入库 | 清单里只写 `${env:XING_VIDEO_API_KEY}`；`.env.example` 只列名 |
| 安装时注入 | 优先读进程环境，其次 `~/.agent-collect/.env`（gitignore） |
| 生成物不入库 | `dist/`、`state.json` 全在 gitignore；深链里带密钥，绝不外发 |
| 明文风险知情 | cc-switch 会把 MCP env 存进自己的 sqlite 和各客户端配置（本机明文），这是它的既有行为，不是本设计引入的 |
| 泄露处置 | 现有 `cordis.patch.yml` 里已有明文 key，建议轮换一次并改成引用环境变量（DSH 的 MCP 配置支持 `env` 透传，但客户端本身要能读到） |

另外 `ac doctor` 会检查：清单里有没有漏网的形如 `sk-…` 的字符串、`state.json` 是否被误加进 git。

---

## 12. 迁移步骤（确认后执行）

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

1. **新增工具**：`ac add <本机路径或 owner/repo>` → 填中文 `summary` / `features` → `ac list` 自检 → 提交。
2. **上游更新**：cc-switch 自己按 SHA-256 检测；`ac` 只负责 `checked_at` 的复核提醒（`ac doctor` 里报「超过 180 天未核对」）。
3. **README 不手写**：`ac readme` 生成，CI 里跑一次 `ac readme --check` 防止漂移。
4. **体积红线**：单个条目入库体积 > 200KB 就拒绝（`ac doctor` 检查 `vendor/` 与 `catalog/`），开源内容一律链接。
5. **命名**：跨宿主条目带宿主前缀；`id` 与 `server.name` 区分开（前者是仓库内标识，后者是写进客户端配置的键名）。

---

## 14. 风险与待验证

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| ~~MCP 深链的 `apps=dsh` 未实测~~ | — | **已核对 v4.0.52 源码**：`parse_mcp_apps` 支持 `dsh`，Base64 接受 URL-safe 无填充 |
| 同名 MCP 已存在时深链不更新配置 | 换了路径但客户端还在用旧的 | `ac plan` 检测并提示「先在 cc-switch 删掉再导入」 |
| DSH 插件必须 `link:` 仓库 | 仓库移动即失效 | `ac doctor` 比对路径并提示；需要稳定时 `--copy` |
| cc-switch 升级改深链格式 | 链接失效 | `ac` 记录适配的 cc-switch 版本（读 `settings.json` 的 `whatsNewSeenVersion`），不匹配时降级为粘贴 JSON |
| 双写冲突 | 同一 MCP 被两边各写一份 | `managed_by` 单写入者 + `ac doctor` 检查 `cc-switch-mcp-*` 前缀 |
| 上游删库/改路径 | 条目失效 | `ac update` 用 `git ls-remote` 探活，失败标记 `deprecated` |
| 上游仓库巨大（ppt-master 40MB） | 首次安装慢 | `--direct` 用 `git clone --depth 1 --filter=blob:none --sparse` 只取子目录 |

仍未验证（不影响主链路）：cc-switch 的「从应用导入」是否读 DSH 的 MCP 配置；`enableClaudePluginIntegration` 打开后 Claude 插件能否由 cc-switch 接管。

---

## 15. 实施路线

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| v0（半天） | 迁移目录 + 落地 5 条清单 + `ac list / plan` 只读命令 | 仓库瘦到 1.7MB，能看懂清单 |
| v1（1~2 天） | `ac install`（cc-switch 深链 + DSH 插件直装）+ `export` + `doctor` | 新机一条命令恢复 |
| v2 | `--direct` 全自动通道、`ac add` 反收录、`ac readme` 生成 | 脱离 GUI 也能铺，双向对账 |
| v3（可选） | 读 `~/.cc-switch/cc-switch.db` 的 `mcp_servers` 反向生成清单；`kind: prompt` / `provider` | GUI 里加的也能被记录 |

---

## 附一：`ac readme` 生成的 README 长什么样

```markdown
# agent-collect

我的智能体工具清单：自研的留源码，开源的只记一条安装链接。
换电脑 → `node tools/ac/ac.mjs install --all --apply`。

| 工具 | 类型 | 谁管 | 说明 |
| --- | --- | --- | --- |
| Xing 视频工坊 | DSH 插件 | agent-collect | 在 DSH 里直接生成视频：5 个工具 + Web 面板 |
| Xing Video MCP | MCP | cc-switch | 星火视频模型的通用 MCP，任意客户端可调 |
| PPT Master | Skill | cc-switch | 把文档/网页/PDF 转成可编辑的原生 PPTX |
| Anthropic 文档技能包 | Skill | cc-switch | Word/PDF/PPT/Excel 的读写与校验（官方维护） |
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
| 只靠 cc-switch 当事实源 | cc-switch 的数据是本地 sqlite，不可 review、不可 diff、跨机要整库搬；DSH 插件它根本装不了。所以是「仓库声明 + cc-switch 执行」 |
