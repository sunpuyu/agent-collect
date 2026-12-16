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

   另设用户环境变量 `UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple` 兜底（覆盖不读 uv.toml 的调用方式）。实测清华镜像 216ms 响应。
2. **预热缓存**：`uv tool install mcp-for-blender`，走镜像 3.7 秒装完 31 个依赖；之后 `uvx` 命中本地缓存，不再每次联网解析。
3. **给 DSH 的该 MCP 条目加启动超时**：在 profile 的 `cordis.patch.yml`（`~/.dsh/profiles/desktop/cordis.patch.yml`）里 `magpie-mcp-blender` 的配置加：

   ```yaml
   startupTimeoutMs: 10000
   failOnStartupError: false
   reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30000, maxAttempts: 10 }
   ```

   即使连不上也不阻塞宿主启动，失败转后台重连。注意：DSH 配置只能由 ac 或 magpie 写，不要手改其他宿主配置（见 AGENTS.md）。

### 验证

- 与 DSH 相同的 `uvx mcp-for-blender` 命令端到端实测：0.6 秒拉起 python 服务（此前十几分钟起不来）；测试进程整树清理，无残留孤儿进程。
- 重启 DSH 后 blender MCP 正常出现在可用服务列表，修复生效。

### 可复用的经验

- **凡是用 `uvx` / `npx` 这类「每次启动先解析下载」的启动器跑 stdio MCP，都要先配国内镜像 + 预热缓存**，否则慢网络下每次启动都是一次联网赌博。
- **MCP 条目一律配 `startupTimeoutMs` + `failOnStartupError: false` + `reconnect`**：宿主启动等整棵插件树激活，任何一条慢连接都会拖住整个 GUI；单个 MCP 连不上应该转后台重连，而不是阻塞启动。
- **「进程每隔约 61 秒重生一次」是 60 秒 initialize 超时 + 500ms 退避的指纹**，见到这个节奏先查 MCP 首连超时，别瞎猜宿主本身慢。
- 排查顺序：先看进程树/时间线 → 追异常进程的网络连接 → 读宿主与 MCP 客户端的启动阻塞代码 → 逐个排除其他插件嫌疑。
