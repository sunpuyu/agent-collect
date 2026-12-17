# 故障排查案例

收录安装/使用本清单工具时踩过的坑与修复过程，供换机重装和排查同类问题时参考。
路径一律用环境变量写法，不记本机绝对路径；密钥不入库。

## 案例 1：装了 MCP for Blender 后 DSH 启动要五分钟（2026-12-16）

涉及条目：[mcp-for-blender](../catalog/mcp-for-blender.json)（magpie 条目 `magpie-mcp-blender`，stdio，`cmd /c uvx mcp-for-blender`）。

### 症状

- DSH 桌面版启动约 5 分钟 GUI 才就绪；首次安装当天更是等了约 30 分钟。
- 任务管理器里出现多个孤儿 `uv.exe tool uvx mcp-for-blender` 进程（间隔约 1 分钟一个），但始终看不到 Blender MCP 的 python 服务进程。

### 排查过程

1. **启动时间线**：宿主进程早已拉起，GUI 迟迟不 ready；期间孤儿 uvx 进程不断新增，服务进程始终没出现。
2. **追网络**：uv 只有一条到 PyPI 的 Fastly CDN（IPv6 `2a04:4e42:600::223:443`）的连接，持续数分钟；启动 12 分钟后还在下载 jsonschema、uvicorn 等依赖。本机没配任何 PyPI 镜像。
3. **读代码确认阻塞机制**：
   - 桌面宿主要等整棵插件树激活完成才给 GUI 发 ready（DSH 源码 `desktop-host/lib/index.js:863→891`、`app-boot/lib/index.js:5870` 的 `await loader.await()`）；
   - MCP 客户端没配 `startupTimeoutMs` 时，首次连接用 SDK 默认约 60 秒的 initialize 超时（`connection.ts:445`）；
   - 实测 uvx 第 1 次→第 2 次恰好间隔 61 秒 = 60 秒超时 + 500ms 重连退避，完全吻合。
4. **排除其他嫌疑**：windows-mcp.exe 实测 2.08 秒响应；remote-config 是后台拉取不阻塞；magpie 网关、billion-context 代理均正常。

### 根因

`uvx` 每次启动都直连 PyPI 重新解析/下载依赖，而本机访问 PyPI 极慢 → 每次启动干等约 60 秒 initialize 超时，服务还迟迟起不来；超时后按退避反复重连，孤儿进程越积越多，宿主启动被这条 MCP 连接拖住。

### 修复（三步，缺一不可）

1. **配 uv 国内镜像**：新建 `%APPDATA%\uv\uv.toml`（Windows；Linux/macOS 为 `~/.config/uv/uv.toml`）：

   ```toml
   [[index]]
   url = "https://pypi.tuna.tsinghua.edu.cn/simple"
   default = true
   ```

   另设用户环境变量 `UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple` 兜底（覆盖不读 uv.toml 的调用方式）。同一个包的元数据：直连 `pypi.org` 1.4 秒，清华镜像 0.18 秒。
2. **预热缓存**：`uv tool install mcp-for-blender`（走镜像 4.6 秒装完 31 个依赖）。`uvx` 的临时环境建在 uv 缓存里，所以真正的收益是把依赖灌进缓存；缓存热了 `uvx` 起服务只要 0.9 秒。
3. **给 DSH 的该 MCP 条目加启动超时**：desktop 和 web 两个 profile 的 `cordis.patch.yml`（`~/.dsh/profiles/*/cordis.patch.yml`）里，`magpie-mcp-blender` 的 `config` 加：

   ```yaml
   startupTimeoutMs: 25000
   failOnStartupError: false
   reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30000, maxAttempts: 10 }
   ```

   取值理由：清空缓存后的冷启动实测 12～19 秒（镜像，两次）、50 秒（直连）。10 秒、15 秒都会误杀真实的冷启动，25 秒留出余量又不到默认 60 秒的一半。超时后 `failOnStartupError: false` 让它转后台重连（`reconnect` 在 MCP 客户端里默认就是开着的），不挡宿主启动。

   **这一步 magpie 替代不了**：`magpie library mcp set blender timeout=25` 只会写进 codex 的 `startup_timeout_sec`；`magpie.exe` 里根本没有 `startupTimeoutMs` / `failOnStartupError` 这两个键（全文搜索 0 命中），DSH 条目目前只能改 profile 的 `cordis.patch.yml`。这是 AGENTS.md「DSH 配置只由 ac 或 magpie 写」目前唯一的已知例外，改完在案例里记一笔。

### 2026-12-17 复检：修复会「自己消失」

隔一天按上面的三步核对，两项已经不在了，第三步则从来没落到 DSH 上：

- `%APPDATA%\uv\uv.toml` 不存在，用户环境变量 `UV_DEFAULT_INDEX` 也没设；
- `%APPDATA%\uv\tools` 是空的（`uv tool install` 的产物没了），只剩 uv 缓存还是热的；
- desktop / web 两个 profile 的 `magpie-mcp-blender` 都没有 `startupTimeoutMs`。

所以 12-16 那次「重启后正常」只是因为缓存还热，冷路径一直没修好。补修前后实测：

| 场景 | 服务起来耗时 |
| --- | --- |
| 缓存热、无镜像（复检当时的现状） | 0.88 s |
| 清空缓存、直连 `pypi.org` | 50.2 s |
| 清空缓存、清华镜像（显式给 `UV_DEFAULT_INDEX`） | 12.0 s |
| 清空缓存、只靠 `uv.toml` 里的镜像 | 19.1 s |

换机、`uv cache clean`、或包版本更新导致重新解析时，问题会原地复发；50 秒已经贴着 60 秒的 initialize 默认超时。

### 复核清单

```powershell
Test-Path "$env:APPDATA\uv\uv.toml"                              # 镜像配置在不在
[Environment]::GetEnvironmentVariable('UV_DEFAULT_INDEX','User')  # 兜底环境变量
uv tool list                                                      # 预热副本还在不在
Select-String "$env:USERPROFILE\.dsh\profiles\*\cordis.patch.yml" -Pattern startupTimeoutMs
```

冷启动计时（不污染真缓存）：把 `UV_CACHE_DIR`、`UV_TOOL_DIR`、`UV_TOOL_BIN_DIR`、`UV_PYTHON_INSTALL_DIR` 全指到一个空目录，再跑 `uvx mcp-for-blender`，计时到日志出现 `BlenderMCP server starting up`。

**陷阱**：在 DSH 的 workspace-write 沙箱里跑 uv 会报 `Could not acquire lock ... os error 5`，那是沙箱拒绝写缓存锁，不是 uv 或网络故障；测速要么在沙箱外跑，要么把上面四个变量指到可写目录。

### 验证

- 与 DSH 相同的 `uvx mcp-for-blender` 命令端到端实测：缓存热时 0.9 秒拉起 python 服务（此前十几分钟起不来）；测试进程整树清理，无残留孤儿进程。
- `magpie library sync` 不会覆盖手加的 `startupTimeoutMs` 等键（实测连跑两次仍在）；但重新 `magpie library mcp add` 会按 library 重建该条目，手加键会丢，改完用上面的复核清单再查一遍。
- 重启 DSH 后 blender MCP 正常出现在可用服务列表，修复生效。

### 可复用的经验

- **凡是用 `uvx` / `npx` 这类「每次启动先解析下载」的启动器跑 stdio MCP，都要先配国内镜像 + 预热缓存**，否则慢网络下每次启动都是一次联网赌博。
- **MCP 条目一律配 `startupTimeoutMs` + `failOnStartupError: false` + `reconnect`**：宿主启动等整棵插件树激活，任何一条慢连接都会拖住整个 GUI；单个 MCP 连不上应该转后台重连，而不是阻塞启动。
- **「进程每隔约 61 秒重生一次」是 60 秒 initialize 超时 + 500ms 退避的指纹**，见到这个节奏先查 MCP 首连超时，别瞎猜宿主本身慢。
- **「修过一次」不等于「还在」**：这类修复散在仓库外三处（uv 全局配置、uv 缓存/tools、各宿主 profile 的 MCP 条目），清缓存、换机、重装宿主都会掉。留一份复核清单，复发时先跑它再看别的。
- **同一个 MCP 在不同宿主的超时字段不一样**：DSH 是 `startupTimeoutMs`（默认 60 秒、`reconnect` 默认开），codex 是 `startup_timeout_sec`，magpie 的 `timeout=` 只写 codex。别以为配了一个宿主就全都有了。
- 排查顺序：先看进程树/时间线 → 追异常进程的网络连接 → 读宿主与 MCP 客户端的启动阻塞代码 → 逐个排除其他插件嫌疑。
