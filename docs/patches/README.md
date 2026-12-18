# 补丁区

这里放「上游不改、我们自己加的东西」：一个开源仓库的改动以补丁形式随本仓库走，不再为它单开 fork。

## 为什么存补丁而不是 fork

- 上游仓库只有几百行的地方要改，维护一个长期 fork 的成本（同步、rebase、CI 空转）比收益高。
- 本仓库规则（`AGENTS.md` 第 4 条）就是「开源内容不入库：只记 `owner/repo` + 子目录 + ref」，补丁属于「我们自己改的代码」，可以入库；上游整份源码不入库。
- 换机/重装可以完全复现：克隆上游到指定 tag → 打补丁 → 按目录安装。

## 现有补丁

| 补丁 | 上游 | 基线 | 用途 |
| --- | --- | --- | --- |
| `opencode-teleagent-auth-0.2.3.patch` | `anbulang/opencode-teleagent-auth` | `v0.2.2`（`24ceb9a`） | magpie 供应商插件补齐客户端身份头、稳定会话/轮次标识、HTTP/2 传输、补录 3 个目录模型 |

## 打补丁（以 opencode-teleagent-auth 为例）

```powershell
git clone https://github.com/anbulang/opencode-teleagent-auth.git C:\sunpuyu\AI\github\opencode-teleagent-auth
git -C C:\sunpuyu\AI\github\opencode-teleagent-auth checkout v0.2.2
git -C C:\sunpuyu\AI\github\opencode-teleagent-auth am C:\sunpuyu\AI\github\agent-collect\docs\patches\opencode-teleagent-auth-0.2.3.patch
# 让 magpie 按路径加载这份源码（不复制进 plugins/node_modules）
magpie plugin rm opencode-teleagent-auth
magpie plugin add C:\sunpuyu\AI\github\opencode-teleagent-auth
```

`git am` 会保留原作者、提交信息与 UTF-8；`git apply` 也能打，但丢掉提交记录。打完跑一次上游自带的测试（本项目是 `bun test`）。

## 生成补丁

```powershell
git -C <本地 clone> format-patch <基线提交>..<改动提交> --stdout > docs\patches\<名字>.patch
```

生成后先验证：在一个干净 worktree 上 `git apply --check`，再真打一遍，把结果与该改动提交做 `git diff` 对比，必须为空。`opencode-teleagent-auth-0.2.3.patch` 就是这么验过的（8 个改动文件 + 2 个新增文件，与 fork 提交 `40b1514` 完全一致）。

## 已知代价

- 补丁钉在基线 tag 上，上游发新版时 `git am` 可能冲突，需要手工解（这是选补丁而非 fork 的唯一损失）。
- 补丁文件本身不进任何上游仓库，也不发布；它只在本仓库里有意义。
