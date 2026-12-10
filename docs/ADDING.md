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

## 3. 选 `managed_by`

| 取值 | 什么时候用 |
| --- | --- |
| `cc-switch` | MCP、Skill、Prompt —— cc-switch 面板里能看见的 |
| `agent-collect` | DSH 插件（Cordis bundle）这类 cc-switch 管不了的 |
| `manual` | 需要官方 CLI 交互确认的，如 Claude 插件 marketplace |

## 4. 自检并同步 README

```powershell
node tools/ac/ac.mjs plan <id>        # 干跑，看动作是否符合预期
node tools/ac/ac.mjs readme           # 从 catalog 重新生成 README（不要手改）
node tools/ac/ac.mjs verify           # 必须 0 problems
```

`verify` 会检查：字段是否齐、中文描述有没有留 TODO、`vendor/` 里有没有没登记的孤儿工具、README 是否和 catalog 一致、`local.path` 是否存在。有问题它会直接告诉你该跑哪条命令。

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
- 单个条目入库体积 > 200KB 一律拒绝（`ac doctor` 会拦）。
