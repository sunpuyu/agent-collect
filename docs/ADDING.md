# 新增一个条目（5 步）

> 先读 [AGENTS.md](../AGENTS.md)。这里的每一步都由 `ac verify` 检查，漏了会被拦下。

## 1. 生成骨架

```powershell
# 从本机已装的目录反收录（自研或已 clone 下来的开源项目）
node tools/ac/ac.mjs add D:\path\to\tool --kind skill

# 或直接给上游仓库（只记链接，不下载）
node tools/ac/ac.mjs add owner/repo --kind mcp
```

三种来源的写法不同：

| 来源 | 字段 | 说明 |
| --- | --- | --- |
| GitHub | `upstream` | `repo` + `path`（子目录）+ `ref`；不复制内容 |
| 自研 | `local` | 源码放 `vendor/`，填相对路径 |
| 网站 | `web` | 只有 ZIP/安装包时用；`url` + 可选 `sha256`，安装步骤写 `install.manual`，`managed_by` 必须是 `manual` |

`upstream` / `local` / `web` 三选一，`ac doctor` 会查。

## 2. 填中文描述（必填，不能留 TODO）

- `summary`：一句话说**它替你做什么**，≤80 字。
  ✅「把网页转成可编辑 PPT」 ❌「基于 Python 的 PPT 生成工具」
- `features`：3~5 条，每条一个能力，动词开头。
- `notes`：坑、依赖、是否需要 key、和哪个条目功能重叠。

## 3. 选 `managed_by`（按优先级）

先问一句：**magpie 管得了吗？管得了就必须用它**，它是第一选择，不是备选。

| 优先级 | 取值 | 什么时候用 |
| --- | --- | --- |
| 1 | `magpie` | MCP、Skill、Prompt —— magpie Library 里能看见、能开关的，一律走这里（MCP 由 ac 调 CLI 直装，Skill 走 GUI） |
| 2 | `agent-collect` | magpie 完全看不见的：DSH 插件（Cordis bundle）、registry 分发的 bundle |
| 3 | `manual` | 需要官方 CLI 交互确认的（Claude 插件 marketplace）、非 Git 的安装包 |

走 2 / 3 必须在 `notes` 里写清「magpie 为什么不行」，`ac verify` 会拦住没写原因的条目。
判断不了 magpie 行不行，就按 `docs/DESIGN.md` §7 的能力矩阵查，别猜。

## 4. 自检并同步 README

```powershell
node tools/ac/ac.mjs plan <id>        # 干跑，看动作是否符合预期
node tools/ac/ac.mjs readme           # 从 catalog 重新生成 README（不要手改）
node tools/ac/ac.mjs verify           # 必须 0 problems
```

`verify` 会检查：字段是否齐、中文描述有没有留 TODO、`vendor/` 里有没有没登记的孤儿工具、README 是否和 catalog 一致、`local.path` 是否存在、绕过 magpie 的条目有没有写明原因。有问题它会直接告诉你该跑哪条命令。

## 5. 提交

```powershell
git add catalog/<id>.json README.md
git commit -m "catalog: 新增 <name>"
```

装一次钩子，之后每次提交都会自动跑 `verify`：

```powershell
node tools/ac/ac.mjs hooks install
```

## 硬性规则

- 开源项目**只写链接**（`upstream.repo` + `path` + `ref`），不复制内容进仓库。
- `upstream.checked_at` 必填：填你**核对过**仓库和子目录有效的那天（`verify` 会查格式）。
- 拿不准的（仓库地址、包名、装到哪个宿主、功能怎么描述）先问，不要编；宁可留 TODO 让 `verify` 拦住。
- 任何 key / token / 本机绝对路径都不入库；路径用 `${repo}`，密钥用 `${env:NAME}`。
- **密钥值由人填**：agent 只告诉你填哪个变量、填哪个文件；它只在明确授权下搬运已有 key，且不读值、不打印、不进命令参数。
- `ac verify` 会扫明文密钥：仓库里没被 `.gitignore` 忽略的直接判失败，已忽略的（如本机 `.env`）只提醒；`~/.agent-collect/out` 里的同样只提醒。MCP 配置里 env 以 `${NAME}` 引用透传，不含真实密钥；magpie 无 MCP/Skill 深链，不再生成 `deeplinks.*`。
- 单个条目入库体积 > 200KB 一律拒绝（`ac doctor` 会拦）。
