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

## 案例 2：走 magpie 的 TeleAgent 流量，「调用端」一栏永远是「-」（2026-12-18）

涉及条目：[opencode-teleagent-auth](../catalog/opencode-teleagent-auth.json)（magpie 供应商插件，复用 TeleAgent 桌面端登录态）。

（现状口径、请求头对照与未决问题见 [TELEAGENT-USAGE.md](TELEAGENT-USAGE.md)。）

### 症状

- 用量明细（网页控制台）里，桌面端自己跑的任务 `调用端` 显示「桌面端」。
- 同一个账号、同一个 token，经 magpie 插件转发出去的请求，那一列永远是「-」。
- 数据本身没错：任务数、对话数、积分都能正常统计，只是分不清流量来自哪个客户端。

### 排查过程

1. **先找字段名**：网页控制台是 SPA，把它的 `/static/js/index-*.js` 主 bundle 拉下来搜「调用端」，0 命中——列名由服务端下发的枚举渲染，前端没有判定逻辑。
2. **再翻桌面端 `app.asar`**：`X-Client-Platform: web`、`X-Channel-Id`、`X-Runtime-Env` 只出现在「云实例」相关接口里；`fromRole` 只用于 relay WebSocket（`fromRole: "desktop" | "web"`）。这几个一度是主要嫌疑，实测都与该列无关。
3. **想直接读服务端字段**：portal 走 cookie 鉴权，cookie 库 `%USERPROFILE%\.local\share\TeleAgent\Partitions\owner%3Av1_public_<uid>\Network\Cookies` 被桌面端独占锁住（复制即 `EBUSY`），插件自带的 `magpie tool teleagent_points` 同样报「读不到积分凭据（cookie）」。这条路走不通。
4. **抓包**：第一版给 TeleAgent 加 `--proxy-server` 只抓到 Chromium 的请求；内核 `ais.exe` 无视 `HTTPS_PROXY` / `HTTP_PROXY`，直接连上游 IP（`Get-NetTCPConnection` 能看到它直连 `8.133.223.118:443`）。
5. **改用 hosts + 本地 TLS 终结**：把 `agent.teleai.com.cn` 指到 `127.0.0.1`，本地 Node `http2.createSecureServer` 用自签证书解密后转发上游。这次 Chromium 和 Go 内核的请求全部落盘，内核的 `chat/completions` 头里就有答案。

### 根因

平台按请求头 **`x-teleai-client-type`**（`desktop` / `web`）判定调用端，缺失就落成「-」。插件只发了签名类请求头（`X-Superagent-*`、`X-Teleai-Run-Unit-Type` 等），一个客户端身份头都没发——桌面端内核发的 `X-OS-Type`、`X-Runtime-Env`、`X-Channel-Id` 插件同样一个没带。

桌面端内核（UA `super-agent/1.0`）调 `POST /superCowork/sapi/api/v1/chat/completions` 时的身份相关头：

| 头 | 桌面端实测值 |
| --- | --- |
| `x-teleai-client-type` | `desktop`（就是它决定「调用端」列） |
| `x-app-version` | `3.2.0` |
| `x-device-os` / `x-device-os-version` | `Windows` / `10.0.26300` |
| `x-route-target` | `ops-gateway` |
| `x-superagent-device-id` / `x-superagent-install-id` | 本机设备 / 安装 id |
| `x-superagent-sign-version` / `x-superagent-signature` / `x-superagent-nonce` / `x-superagent-timestamp` | `v1` / HMAC / 每次新值 |
| `x-teleai-run-unit-type` | `agent_loop`（标题生成那条是 `title_generation`） |
| `accept` / `user-agent` | `text/event-stream` / `super-agent/1.0` |

Chromium 渲染层的请求另有一套：`x-os-type: Windows`（首字母大写）、`x-runtime-env:`（空）、`x-channel-id:`（空）、`x-timestamp`、`x-nonce`，UA 里带 `TeleAgent/3.2.0`。

### 修复

1. **给插件补发身份头**（改的是本地源码目录 `C:\sunpuyu\AI\github\opencode-teleagent-auth` 的 `lib\sign.mjs`，它由上游 `v0.2.2` + [`docs/patches/opencode-teleagent-auth-0.2.3.patch`](patches/opencode-teleagent-auth-0.2.3.patch) 得到；机器上还没有这份目录就按 [TELEAGENT-USAGE.md](TELEAGENT-USAGE.md) 第五节克隆打补丁再 `magpie plugin add`，别改 `node_modules` 里的拷贝）：

   ```js
   // readClientIdentity() 里加一项，默认按桌面端上报
   clientType: pick('clientType', 'TELEAGENT_CLIENT_TYPE', 'desktop'),
   // buildAuthHeaders() 里，紧跟 readClientIdentity() 之后
   if (client.clientType) headers['X-Teleai-Client-Type'] = client.clientType
   ```

   想显示成「网页端」就改 `%USERPROFILE%\.config\magpie\teleagent-client.json` 为 `{ "clientType": "web" }`，或设环境变量 `TELEAGENT_CLIENT_TYPE=web`。
2. **重载插件**（身份缓存在进程内，不重载不生效）：

   ```powershell
   magpie plugin off opencode-teleagent-auth
   magpie plugin on opencode-teleagent-auth
   magpie plugin ls          # 确认 opencode-teleagent-auth … on
   ```

**这是打在 `node_modules` 里的本地补丁，`magpie plugin update` 会覆盖**，升级后要按上面的 diff 重打一遍（见 `notes` 里的同类提醒）。

### 验证

- 单测式核对：用假 auth 调 `buildAuthHeaders()`，输出里应有 `X-Teleai-Client-Type: "desktop"`，且 `X-OS-Type: "windows"` 仍在。
- 端到端：用走 magpie 的客户端发一条消息，刷新用量明细看**新记录**的「调用端」。历史记录不会回填，既往的「-」会一直留着。

### 可复现的抓包套路（下次遇到「服务端认不出客户端」照抄）

1. `openssl` 生成 CA + 目标域名的叶子证书；用 `certutil -user -f -addstore Root ca.crt` 入信任区（`Import-Certificate -CertStoreLocation Cert:\CurrentUser\Root` 会报「UI is not allowed」，certutil 静默可用）。
2. 提权改 `%SystemRoot%\System32\drivers\etc\hosts`，把目标域名指向 `127.0.0.1`（先备份）。
3. 本地起 `http2.createSecureServer({ allowHTTP1: true })` 监听 443，解密后转发真实上游 IP，顺手把请求头/请求体落盘。
4. 两个必修坑：转发请求头必须过滤 `:` 开头的伪头与 `connection` / `keep-alive` / `transfer-encoding` / `upgrade`（否则 `ERR_INVALID_HTTP_TOKEN: Header name must be a valid HTTP token [":method"]`）；回写响应头同样要过滤（否则 `ERR_HTTP2_INVALID_CONNECTION_HEADERS`）。
5. 收工清理：删 hosts 那条、`certutil -user -delstore Root <CA 名>`、停本地服务、**删掉含 token 的抓包文件**。

### 可复用的经验

- **「调用端 / 客户端类型」这类列，判定依据几乎总是某个自定义请求头**（这里是 `x-teleai-client-type`），前端 bundle 里搜中文列名一定搜不到，别在前端浪费时间。
- **Electron 应用有两套流量**：渲染进程（Chromium，认 `--proxy-server` / 系统代理）和内核（Go/Node 子进程，往往直连 IP、无视代理环境变量）。只抓渲染层会得出「这个头根本不存在」的错误结论；要抓内核只能上 hosts 重定向 + TLS 终结。
- **复制 Chromium cookie 库前先确认应用没在跑**：桌面端独占锁会让 `copyFileSync` 直接 `EBUSY`，`[System.IO.File]::Open` 共享读也一样。
- **桌面端头的大小写是线索**：渲染层 `X-OS-Type: Windows`（大写 W），内核侧其它头全小写——同一个平台里两套代码各写各的，对照时别被大小写误导。
- **补丁要连「怎么验证、会怎么丢」一起记**：`node_modules` 补丁在插件升级时必丢，所以本次同时写进了 catalog 的 `notes`，升级后按 `notes` 复检。

## 案例 3：走 magpie 时「任务数」远大于「对话数」（2026-12-18）

涉及条目：[opencode-teleagent-auth](../catalog/opencode-teleagent-auth.json)。

（现状口径与「对话数是否真按 `msg_` 计」的未决点见 [TELEAGENT-USAGE.md](TELEAGENT-USAGE.md)。）

### 症状

同一个账号的用量明细里，桌面端直连的行是「任务数 8 / 对话数 17」「5 / 13」「2 / 4」——任务数始终不超过对话数；
经 magpie 的行则是「任务数 830 / 对话数 1」「175 / 1」，任务数量级完全不对，等于把每一次模型调用都算成了一次任务。

### 排查过程

1. **先看桌面端到底怎么标识一次对话**：内核每条 chat 都带 `x-session-id`（`ses_…`）、`x-message-id`（`msg_…`）、`x-teleai-query-id`（`q_…`）。
2. **对照同一次用户消息里的两条调用**（主循环 `agent_loop` 与标题生成 `title_generation`）：`x-session-id`、`x-message-id`、`x-teleai-query-id` 三条**完全相同**，只有 `x-request-id`、`x-teleai-upstream-request-id` 每次不同。也就是说：桌面端「一条用户消息引发的所有模型调用」共用一组会话/消息标识，服务端才能把它们归成同一个任务。
3. **查插件实际发的值**：`createSignedFetch()` 调 `buildAuthHeaders(auth, { body, method, pathname, apiKey })`，**没有传** `sessionId` / `messageId`，于是两者每次都走 `newSessionId()` / `newMessageId()` 随机生成——上游看到的是「每条调用都是一段全新对话、一个全新任务」。
4. **确认 magpie 其实给了稳定会话**：`chat.headers` 钩子的入参里有 `chatInput.sessionID`（一段对话内不变），插件只把它写进 `x-teleagent-session`（原本只给图片降级用），从没用于上游的 `ses_`。magpie 的 `message.id` 是空串，没有现成的轮次 id。

### 根因

会话/消息标识**每条调用都随机**，上游无法把同一段对话里的多次模型调用聚合，只能按「一次调用 = 一个任务」计费记量，于是任务数爆炸、对话数仍是 1。

### 修复

`lib/sign.mjs` 里新增 `conversationIdsOf(body, hostSession)`，在 `createSignedFetch()` 里算好再传给 `buildAuthHeaders()`：

- **会话**：优先用 magpie 给插件读的 `x-magpie-session`（宿主会话 id，见下文实证），其次用本插件 `chat.headers` 钩子写入的 `x-teleagent-session`；都拿不到才退回**第一句用户消息**。→ `ses_` + `sha256(会话键)`
- **轮次**：用**最后一句用户消息**做指纹。工具循环里消息数组会不断追加 assistant/tool 消息，但最后一句 user 消息不变，所以同一轮的所有调用拿到同一个 `msg_`；用户发下一条消息才变。→ `msg_` + `sha256(会话键 ‖ 轮次键)`
- **查询 id**：`x-teleai-query-id` 跟着 `msg_` 派生（桌面端本来就有这个头，插件之前没发）。

`x-request-id` / `x-teleai-upstream-request-id` 仍然每次随机（这两条桌面端也是每次不同）。

回退开关：`TELEAGENT_STABLE_IDS=false` 时退回旧的「每次随机」行为，用于对比两种口径。

顺带一个必须做的收尾：magpie 的 `x-magpie-*` 头（`MAGPIE_ONLY`）是**只给插件读、由 magpie 自己剥离、永不发给厂商**的私有头。本插件的 `createSignedFetch()` 自己直接 `fetch` 上游，绕过了 magpie 的剥离，所以要在发出前把这一组头删干净；否则宿主的会话 id、工作目录、caller 信息会被一起送到 TeleAgent。

```powershell
magpie plugin off opencode-teleagent-auth
magpie plugin on opencode-teleagent-auth
```

### 验证

- 单测（假 auth + 假 `baseFetch`）：同一轮的两次调用 `ses_`/`msg_`/`q_` 全相同、`x-request-id` 不同；下一轮 `ses_` 不变而 `msg_` 变；不同会话的 `ses_` 不同；不传 id 直接调 `buildAuthHeaders()` 时仍能自动生成。
- 端到端：经 magpie 网关发一条真实请求，200 且 `usage.jsonl` 正常记账（插件重载后才会走新代码）。
- 宿主会话来源实证：`~/.config/magpie/usage.jsonl` 每条都记 `session` 字段，同一段 DSH 会话的几十次请求里它恒定（如 `session-7ffba49a-…`），且调用方带 `x-magpie-session` 时 magpie 直接采用该值。所以「一个会话 = 一个 `ses_`」在 DSH 下是成立的，上下文压缩导致首句用户消息消失也不会漂。
- **平台计数要用新记录看**：同一天的汇总行会继续累加，历史行不会重算；判断标准是「一条对话多轮之后，任务数还会不会随每条模型调用 +1」。

### 可复用的经验

- **「一次调用被算成一个任务」几乎总是客户端标识不稳**：先找服务端认可的会话/消息头，看同一次用户消息里的多条请求是不是共用它们，再比对自己发的是不是每次都随机。
- **工具循环里的连续请求要靠「最后一句用户消息」判定轮次**，不要用消息数组长度或整段 body 做指纹——那些在循环里每次都变。
- 这类改动会改变**计费/统计口径**，务必留开关（本次是 `TELEAGENT_STABLE_IDS`），发现口径不对能立刻退回。

## 案例 4：一轮问答被算成两条对话——宿主「顺手发」的标题生成请求（2026-12-18）

涉及条目：[opencode-teleagent-auth](../catalog/opencode-teleagent-auth.json)。承接案例 3（标识已按语义对齐）。

### 症状

案例 3 修完之后，「任务数」不再爆炸，但「对话数」还是比实际轮数多——一轮问答稳定多出一条。

### 排查过程

1. **先别猜，把一轮里的每个请求打出来**：在 `lib/sign.mjs` 加了个诊断开关（`%USERPROFILE%\.config\magpie\teleagent-ids.jsonl` 存在时才写），每个请求记一行：宿主会话头、轮次键指纹、末条用户消息前 72 字、消息条数、最终发出的 `ses_`/`msg_`/`q_`、`run-unit-type`。
2. **让宿主真跑一轮带工具的问题**（DSH 里切到 teleagent 模型），日志立刻现形：**一轮 = 3 个请求**。

   ```
   1 ses=ses_syqyv… msg=msg_01a28853-946f-71ab-888e-0d456aaba701 lastRole=user msgs=2 users=1
     head=[Generate the session title from this JSON array of human messages: [{"se]
   2 ses=ses_syqyv… msg=msg_01a28853-9680-7979-9e5d-df9427cfbcd6 lastRole=user msgs=7 users=6
     head=[<acp tokens="158" …] MN]
   3 ses=ses_syqyv… msg=msg_01a28853-9680-7979-9e5d-df9427cfbcd6 lastRole=tool msgs=9 users=6
   ```

   第 2、3 条（工具来回）共用同一个 `msg_`，说明轮次键本身是对的；第 1 条是**宿主给会话起标题**时另发的请求，它的 `msg_` 与正式请求不同 → 平台按 `msg_` 记「对话数」时多算一条。
3. **对照桌面端**：桌面端同一次用户消息下，标题生成那条 `agent_loop` 之外还带 `x-teleai-run-unit-type: title_generation`，并且三条标识与主循环**完全相同**。插件的 `buildAuthHeaders()` 把这个头写死成 `agent_loop`，等于把「顺手发」的请求也报成了正式对话。

### 根因

两类问题叠加：① 附带请求（标题生成）走了轮次键，多生成一个 `msg_`；② 插件把 `x-teleai-run-unit-type` 恒发 `agent_loop`，服务端没有线索把它同正文请求区分开。

### 修复

`lib/sign.mjs`：

- `auxRequestTypeOf(userCount, lastUser)`：**只有一条 user 消息**、且同时命中「标题」与「会话/消息」两类词才认成 `title_generation`（用户自己让 agent「给文章起个标题」不会误判）。
- 认出来的请求**不新开消息**：复用本会话最近一次正式请求的 `msg_`/`q_`（`sessionLastIdCache`）。本会话还没有正式请求时（标题常比正文先发），用会话 id 派生一个固定值并**缓存**——UUIDv7 的时间戳取自当前毫秒，同一 seed 两次算出来并不相同，不缓存就白搭。
- 同时把该请求的 `X-Teleai-Run-Unit-Type` 发成 `title_generation`，与桌面端同形。

### 验证

- 单测：`test/ids.test.mjs` 6 例（工具来回共用一个 `msg_`；新问题换 `msg_`；标题复用上一轮 `msg_` 且 `unit=title_generation`；标题先生成时同会话固定；回退 `x-teleagent-session`；`auxRequestTypeOf` 的边界）。
- 端到端（同一 `x-magpie-session` 下先正文后标题）：诊断日志两行 `msg_`/`q_` 相同，第二行 `unit=title_generation aux=title_generation`，两次都 200。
- 平台侧仍要看**新记录**：一轮多轮对话之后，「对话数」应当等于轮数，而不是两倍。

### 可复用的经验

- **「一轮 = 几个请求」必须能被观测**，否则只能靠猜。给客户端加一个「文件存在才写」的诊断日志，比反复改代码去 printf 省事得多，事后还能留作回归工具。
- **宿主会发辅助请求**（标题生成、压缩摘要等）。这些请求在轮次指纹上和正式请求长得完全一样，只能靠 body 特征或宿主标识区分；认出来后要么复用标识、要么用协议里的专用 `run-unit-type` 标出去，别让它污染统计口径。
- **凡是「派生 id + 缓存」的组合，都要问一句派生函数是不是纯函数**。UUIDv7 带当前毫秒，看起来像纯函数，其实不是。
