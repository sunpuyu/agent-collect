# TeleAgent 用量口径：调用端 / 任务数 / 对话数

这份文档讲清楚一件事：**经 magpie 的 `opencode-teleagent-auth` 插件把模型调用转发到 TeleAgent 时，用量明细里的「调用端」「任务数」「对话数」分别由什么决定，我们为了让它们对齐做了什么。**

它跟 [TROUBLESHOOTING.md](TROUBLESHOOTING.md) 案例 2、案例 3 是配套关系：那两篇记的是「怎么发现」，这篇记的是「现在的实现是什么样、还差什么没证实」。

- 涉及条目：[opencode-teleagent-auth](../catalog/opencode-teleagent-auth.json)（magpie 供应商插件，复用 TeleAgent 桌面端登录态）
- 相关：上游 `anbulang/opencode-teleagent-auth` + 本仓库补丁 [`docs/patches/opencode-teleagent-auth-0.2.3.patch`](patches/opencode-teleagent-auth-0.2.3.patch)（生效文件 `lib\sign.mjs`、`lib\h2fetch.mjs`）。**不打 fork**：克隆上游到本地目录、`git am` 打补丁、再 `magpie plugin add <该目录>`（见第五节），magpie 按路径引用、不拷贝进 `%USERPROFILE%\.config\magpie\plugins\node_modules\`，所以改本地文件、重载即生效
- 实测日期：2026-12-18（TeleAgent 桌面端 3.2.0，上游 v0.2.2 + 补丁 0.2.3）

## 一、三列的判定依据

| 用量明细列 | 判定依据（请求头） | 说明 |
| --- | --- | --- |
| 调用端 | `x-teleai-client-type` | `desktop` / `web`；**缺失就显示「-」**。抓包实证，不是前端推断，也不是 `fromRole` / `X-Client-Platform` |
| 任务数 | `x-session-id`、`x-teleai-root-session-id` | 会话级标识，同一会话内必须恒定 |
| 对话数 | `x-message-id`、`x-teleai-query-id` | 轮次级标识；同一个用户轮次里的多次模型调用应保持一致 |

上游的 `chat/completions` 是 `POST https://agent.teleai.com.cn/superCowork/sapi/api/v1/chat/completions`，这些 id 都是**客户端自己生成后带上去的**，不是服务端下发。

### 桌面端内核实测值（作为「标准客户端」的样子）

| 头 | 桌面端值 |
| --- | --- |
| `x-teleai-client-type` | `desktop` |
| `x-app-version` | `3.2.0` |
| `x-device-os` / `x-device-os-version` | `Windows` / `10.0.26300` |
| `x-route-target` | `ops-gateway` |
| `x-teleai-run-unit-type` | `agent_loop`（标题生成是 `title_generation`） |
| `accept` / `user-agent` | `text/event-stream` / `super-agent/1.0` |
| `x-superagent-forward-experience-improvement` | `true`（每条 chat 都带） |
| `x-superagent-forward-task-id` | UUIDv7，同一条任务内不变 |
| `x-os-type` / `x-runtime-env` / `x-channel-id` | **内核 chat 不发**，这三个是渲染层（Electron 网页壳）才带的，详见案例 2 |

同一份抓包里，内核 chat 用的 id 形状也一并记下来（后面「按桌面端形状造 id」就是照这个抄的）：

| 头 | 桌面端形状 | 样例 |
| --- | --- | --- |
| `x-session-id` / `x-teleai-root-session-id` | `ses_` + 24 位 base62（大小写混排，**不是 hex**） | `ses_d789f18a1ffePsd8nkfPx2GKbe` |
| `x-message-id` / `x-teleai-query-id` | UUIDv7（`8-4-4-4-12`，第 13 位是 `7`） | `msg_01a28760-e780-7a97-885b-01b8159ad239` / `q_01a28760-e780-7cf5-a617-b6d9b3ddf87c` |
| `x-request-id` / `x-teleai-upstream-request-id` / `x-superagent-forward-task-id` | UUIDv7 | `01a28760-e972-7d68-9467-41b661832cbb` |

`msg_` 与 `q_` 是同一次用户发送里一起生成的，所以**时间戳段（前 13 字符）完全相同**；UUIDv7 前 48 bit 就是毫秒时间戳，所以这个前缀还带着「什么时候发的」信息。

## 二、插件现在发什么

`buildAuthHeaders()` 会发签名头（`X-Superagent-Timestamp` / `Nonce` / `Sign-Version` / `Signature`、`X-Token`、`X-Superagent-Device-Id` / `Install-Id`、`X-App-Version`、`X-Route-Target`、`X-Teleai-Run-Unit-Type`、`X-Request-Id`、`X-Teleai-Upstream-Request-Id`），再加上本机补丁补的几组：

**① 客户端身份（决定「调用端」，并按内核写法对齐）**

```js
if (client.clientType) headers['X-Teleai-Client-Type'] = client.clientType           // 默认 desktop
if (client.deviceOs) headers['X-Device-OS'] = client.deviceOs                       // 默认 Windows
if (client.deviceOsVersion) headers['X-Device-OS-Version'] = client.deviceOsVersion // 默认 os.release()
headers['X-Superagent-Forward-Experience-Improvement'] = client.forwardExperience   // 默认 true
headers['X-Superagent-Forward-Task-Id'] = forwardTaskId                             // 每个会话一个 UUIDv7
// 渲染层才有的三个：默认不发，只有显式配了值才补上（做对照实验用）
if (client.osType) headers['X-OS-Type'] = client.osType
if (client.clientPlatform) headers['X-Client-Platform'] = client.clientPlatform
if (client.runtimeEnv || client.keepEmpty) headers['X-Runtime-Env'] = client.runtimeEnv
if (client.channelId || client.keepEmpty) headers['X-Channel-Id'] = client.channelId
```

取值优先级：环境变量 > `%USERPROFILE%\.config\magpie\teleagent-client.json` > 默认（桌面端形态）。

```jsonc
// teleagent-client.json 示例：想显示成「网页端」
{ "clientType": "web" }
```

可用键：`clientType`（`desktop` / `web`）、`deviceOs`、`deviceOsVersion`、`forwardExperience`、`authorization`、`transport`、`osType`、`clientPlatform`、`runtimeEnv`、`channelId`、`keepEmpty`（`true` 时连空串也发）。
对应环境变量：`TELEAGENT_CLIENT_TYPE`、`TELEAGENT_DEVICE_OS`、`TELEAGENT_DEVICE_OS_VERSION`、`TELEAGENT_FORWARD_EXPERIENCE`、`TELEAGENT_AUTHORIZATION`、`TELEAGENT_TRANSPORT` 等。

`accept` 也跟着桌面端走：请求体里 `"stream": true` 就发 `text/event-stream`，否则 `application/json`（桌面端标题生成那类一次性请求用的就是 json）。

**② 会话/轮次标识（决定「任务数」「对话数」）**

`createSignedFetch()` 里先算 `conversationIdsOf(body, hostSession)`，结果交给 `buildAuthHeaders()`：

| 头 | 生成方式 |
| --- | --- |
| `x-session-id` / `x-teleai-root-session-id` | `ses_` + `sha256(会话键)` 映射出的 24 位 base62 |
| `x-message-id` | `msg_` + UUIDv7（`sha256(会话键 ‖ `\0` ‖ 轮次键)` 填满随机位） |
| `x-teleai-query-id` | `q_` + UUIDv7，与同轮 `msg_` **同一毫秒**生成，故时间戳段相同 |
| `x-superagent-forward-task-id` | UUIDv7，每个会话一个，整条任务内不变 |

- **会话键**：优先 `x-magpie-session`（magpie 给插件读的宿主会话 id），其次本插件 `chat.headers` 钩子写入的 `x-teleagent-session`；都没有才退回「请求里第一句用户消息」的指纹。
- **轮次键**：请求里**最后一句用户消息**。工具循环里消息数组会不停追加 assistant/tool 消息，但最后一句 user 消息不变，所以同一轮的所有调用共用同一个 `msg_`；用户发下一条消息才变。
- **为什么用进程内缓存**：UUIDv7 的前 48 bit 是毫秒时间戳，如果每次都用 `Date.now()` 现算，`msg_` 每轮内就会变（破坏稳定性）；如果拿哈希硬凑时间戳，又会造出 1970 年那种一眼假的 id。折中：同一轮**第一次**调用时取当前毫秒生成并记住，这一轮后续调用复用（`turnIdCache` / `taskIdCache`，各限 512 条 LRU）。缓存丢了只会让 id 换一个，不影响语义。
- `x-request-id` / `x-teleai-upstream-request-id` 仍然每次随机（桌面端也是每次不同，这两个不是统计口径），只是形状改成 UUIDv7。
- **附带请求（会话标题生成）不新开消息**：宿主给会话起标题时会**另发**一条 `chat/completions`（body 里只有一条 user 消息，内容是「Generate the session title from this JSON array of human messages: …」）。它落在轮次键上就是另一轮，会多拿一个 `msg_`；平台按 `msg_` 记「对话数」，于是一轮问答被记成两条对话（2026-12-18 抓包实证：一轮 = 3 个请求，标题那条 `msg_` 与正式请求不同）。`auxRequestTypeOf()` 认出这种请求（**只有一条 user 消息**，且同时含「标题」与「会话/消息」字样）后：复用本会话最近一次正式请求的 `msg_`/`q_`，并把 `x-teleai-run-unit-type` 改成 `title_generation`（桌面端同形）。本会话还没有正式请求时，同会话的附带请求共用一个由会话 id 派生的固定 `msg_`——这个值必须缓存，UUIDv7 带毫秒时间戳，同一 seed 两次算出来并不相同。

**诊断开关**：`%USERPROFILE%\.config\magpie\teleagent-ids.jsonl` **存在**时，插件每个请求追加一行标识事实（宿主会话头、轮次键指纹、末条用户消息前 72 字、消息条数、最终发出的 `ses_`/`msg_`/`q_`、`run-unit-type`、`aux`）。判断「一轮到底发了几个请求、标识有没有变」只能靠它；删掉文件即关闭。

**为什么会话键要用 `x-magpie-session`**：`%USERPROFILE%\.config\magpie\usage.jsonl` 每条请求都记 `session` 字段，同一段 DSH 会话的几十次请求里恒定（如 `session-7ffba49a-…`），且调用方自带 `x-magpie-session` 时 magpie 直接采用该值。比「首句用户消息」可靠——上下文压缩可能把首句挤掉，那会让会话 id 中途漂移。

**必须剥离 magpie 私有头**：`x-magpie-work-dir` / `x-magpie-work-git` / `x-magpie-fallback` / `x-magpie-session` / `x-magpie-subagent` / `x-magpie-parent-subagent` / `x-magpie-effort` / `x-magpie-caller-*` 是「只给插件读、由 magpie 自己剥离、永不发给厂商」的头（magpie 源码里的 `MAGPIE_ONLY`）。插件自己直发上游、绕过了 magpie 的剥离，所以发送前要删干净，否则宿主的会话 id、工作目录、caller 信息会一起送到 TeleAgent。

**③ 传输层（HTTP/2）**

桌面端内核是 Go，连上游走 HTTP/2（ALPN `h2`）；而 `fetch`（undici）只走 HTTP/1.1。为了让请求在传输层也不露馅，新增 `lib/h2fetch.mjs`：用 `node:http2` 复刻一个 `fetch(url, init) → Response`——伪头（`:method` / `:path` / `:scheme` / `:authority`）、响应头去伪头与 hop-by-hop、用 `ReadableStream` 桥接增量数据、`AbortSignal` 转 `NGHTTP2_CANCEL`，都按 `fetch` 的形状来，所以签名 fetch 的调用点一行没改。

- 传输策略看 `transport`：`auto`（默认，能用 `node:http2` 就用，失败静静退回 `fetch` 并记一条 `stage: "transport"` 日志）、`h2`（强制，不可用直接报错，验证时可钉死）、`fetch`（强制 HTTP/1.1，出问题时的退路）。
- `node:http2` 由 magpie 内置的 Bun 运行时提供（Bun 对它是部分实现），所以默认留了 auto 回退；实测本机可用。

## 三、报文逐项对照（桌面端内核 vs 插件）

2026-12-18 抓的桌面端 `chat/completions` 与插件改完后发出的头，逐项比：

| 头 | 桌面端 | 插件 | 状态 |
| --- | --- | --- | --- |
| `host` / `content-length` / `accept-encoding` | 自动生成 | 自动生成 | ✅ |
| `user-agent` | `super-agent/1.0` | 同 | ✅ |
| `accept` | `text/event-stream` | 同（按 `stream` 判断） | ✅ |
| `content-type` / `cache-control` | `application/json` / `no-cache` | 同 | ✅ |
| `x-app-version` | `3.2.0` | 同（读桌面端安装版本） | ✅ |
| `x-device-os` / `x-device-os-version` | `Windows` / `10.0.26300` | 同 | ✅ |
| `x-route-target` | `ops-gateway` | 同 | ✅ |
| `x-teleai-client-type` | `desktop` | 同 | ✅ |
| `x-teleai-run-unit-type` | `agent_loop` | 同（标题生成那条发 `title_generation`） | ✅ |
| `x-session-id` / `x-teleai-root-session-id` | `ses_`+24 位 base62 | 同形状 | ✅ |
| `x-message-id` / `x-teleai-query-id` | UUIDv7，同一毫秒 | 同形状 | ✅ |
| `x-request-id` / `x-teleai-upstream-request-id` | UUIDv7 | 同形状 | ✅ |
| `x-superagent-forward-task-id` | UUIDv7，任务内恒定 | 同 | ✅ |
| `x-superagent-forward-experience-improvement` | `true` | 同 | ✅ |
| `x-superagent-device-id` / `install-id` / `nonce` / `sign-version` / `signature` / `timestamp` | 有 | 有（签名算法一致） | ✅ |
| `x-token` | 桌面端 JWT | 同一枚 JWT | ✅ |
| `authorization` | `Bearer ` + 30 字符（用途未知，不是鉴权主凭据） | `Bearer magpie`（网关 key） | ⚠️ 长度不同；可填 `authorization` 覆盖 |
| `connection` | 不出现（HTTP/2 无此头） | 走 h2 时也不出现；退回 HTTP/1.1 才会有 | ✅（默认 h2） |
| 其它 | — | 不再发 `x-magpie-*`、`x-teleagent-session`、`x-os-type` | ✅ |

**剩下两处不是改头能消除的**（都属于传输层/内容层，不是「包长得像不像」的问题）：

1. **TLS 指纹**：Go `crypto/tls` 与 Node/OpenSSL（Bun 的 BoringSSL）的 ClientHello、扩展顺序、密码套件偏好都不同，这一层没法靠改头对齐（要一致只能换运行时或上指纹伪装库）。
2. **请求体结构**：桌面端 body 是它自己的 agent 协议（系统提示、工具定义、`agent_loop` 上下文都在里面，实测一条 120 KB），插件发的是宿主的 OpenAI 兼容 body。内容层无法伪装，只能保证协议头一致。

HTTP 版本原本也在这张清单里，现在已对齐：插件默认用 `node:http2` 发请求（见第二节 ③），ALPN 协商出 `h2`，与桌面端同协议。

## 四、语义对照

| 你的口径 | 插件对应 | 结果 |
| --- | --- | --- |
| 一个会话 = 一个任务 | 一个宿主会话 = 一个 `ses_` | 任务数不随模型调用次数增长 |
| 一次用户发送 = 一个对话 | 一次用户发送 = 一个 `msg_` | Agent 内部循环调 LLM 不额外计数 |
| 内部循环不算 | 最后一句用户消息不变 → `msg_` 不变 | 同上 |

## 五、安装方式（上游 + 补丁，不打 fork）、开关与重载

上游 npm 的 `opencode-teleagent-auth@0.2.2` 不改，改动以补丁形式存在 `docs/patches/opencode-teleagent-auth-0.2.3.patch`。**不要**把改动再打到 `%USERPROFILE%\.config\magpie\plugins\node_modules\` 那份拷贝上——按目录安装之后 magpie 引用的是那份源码目录，plugins 下的拷贝已经不存在了。

```powershell
git clone https://github.com/anbulang/opencode-teleagent-auth.git C:\sunpuyu\AI\github\opencode-teleagent-auth
git -C C:\sunpuyu\AI\github\opencode-teleagent-auth checkout v0.2.2
git -C C:\sunpuyu\AI\github\opencode-teleagent-auth am <本仓库>\docs\patches\opencode-teleagent-auth-0.2.3.patch
magpie plugin rm opencode-teleagent-auth                        # 只在从 npm 版切过来时做一次
magpie plugin add C:\sunpuyu\AI\github\opencode-teleagent-auth   # 路径 spec，不复制文件
magpie plugin --json | Select-String 'opencode-teleagent-auth'    # 看 loaded[].files 是否指向该目录
```

升级路径：拉上游新 tag → 尝试 `git am` 同一份补丁（补丁钉在 `v0.2.2`，冲突要手工解）→ 重载；`magpie plugin update` 不再覆盖它。生成/验证补丁的规矩见 [patches/README.md](patches/README.md)。

- `TELEAGENT_STABLE_IDS=false`：退回「每次调用都随机生成 `ses_`/`msg_`」的旧行为，用于对比平台计数口径。
- `transport: "fetch"`（或 `TELEAGENT_TRANSPORT=fetch`）：把发送层退回 HTTP/1.1；`transport: "h2"` 则钉死 HTTP/2，连不上就报错，适合验证。
- 身份缓存与模块都在进程内，改完必须重载：

```powershell
magpie plugin off opencode-teleagent-auth
magpie plugin on opencode-teleagent-auth
magpie plugin ls      # 确认 opencode-teleagent-auth … on
```

注意：`magpie plugin options <名字> '{...}'` 在 PowerShell 下传不进 JSON（引号被剥掉，三次尝试都报 `options are a JSON object`），要改插件选项直接编辑配置或用 cmd 下的 `--%` 之外的办法；身份/传输开关走环境变量或 `~/.config/magpie/teleagent-client.json` 更省事。

## 六、验证

- 单测式核对（假 auth + 假 `baseFetch`）：同一轮两次调用 `ses_`/`msg_`/`q_` 相同、`x-request-id` 不同；下一轮 `ses_` 不变而 `msg_` 变；不同会话 `ses_` 不同；发往上游的头里不再有 `x-magpie-*` / `x-teleagent-session`。
- 头集对比：把插件生成的头 key 集合与桌面端抓包的头 key 集合求差，只剩 `host` / `content-length` / `accept-encoding`（由 HTTP 客户端自动加）；`connection` 在 h2 下也不出现。
- id 形状对比：`ses_` 后面是 24 位大小写混排；`msg_` / `q_` / `x-request-id` 都匹配 `^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`，且同轮 `msg_` 与 `q_` 前 13 字符相同。
- 端到端：经 `http://127.0.0.1:3425/v1` 发一条真实 `teleagent/chat-pro` 请求，200 且 `usage.jsonl` 正常记账。
- 传输层：`transport: "h2"` 下同一地址同步请求 200（1.9 s）且 SSE 正常（26 行、逐字增量、末行 `[DONE]`），说明 Bun 的 `node:http2` 可用、流式桥接没丢数据；`node` 里单独验证过无 token 直连上游返回 `401 invalid token`（ALPN 握手与伪头正常）。
- 平台侧只能看**新记录**：同一天的汇总行会继续累加，历史行不重算。判断标准是「一条对话多轮之后，任务数还会不会随每条模型调用 +1」。
- 附带请求：同一会话下先发一条正式请求、再发一条标题生成请求（探针脚本带同一个 `x-magpie-session`），诊断日志里两行 `msg_`/`q_` **完全相同**，第二行 `unit=title_generation`、`aux=title_generation`；`test/ids.test.mjs` 6 例覆盖「工具来回共用一个 `msg_`」「新问题换 `msg_`」「标题复用上一轮 `msg_`」「标题先生成时同会话固定」「回退 `x-teleagent-session`」。

## 七、尚未证实 / 已知缺口

- **「对话数」的实际口径没有实证**。历史数据是反证：会话/消息 id 全随机时显示的是「175 任务 / 1 对话」，如果平台按 `x-message-id` 去重计对话，那时应该是 175。所以平台很可能只对它能认出的「真实会话」计对话，插件流量未必被算进去。现在的实现是**把标识按语义对齐**（会话→任务、轮次→对话），显示结果需要实测：用 teleagent 模型跑一个 10 轮新会话，次日在用量明细看新行是否为 `1 任务 / 10 对话`。
- **附带请求算不算对话，平台侧还没证实**。插件现在既不新开 `msg_`、又标了 `title_generation`，两种口径下都不该再加一条；但「平台是否按 `run-unit-type` 排除标题请求」只能靠新记录观察。
- 用量明细的分页/查询接口没有拿到（portal 走 cookie 鉴权，cookie 库被桌面端独占锁住，`magpie tool teleagent_points` 同样读不到），所以无法程序化回读核对。
- **报文对齐的实际效果没有验证**：头、id 形状、HTTP/2 已经与桌面端一致，但后台会不会因此把流量认成官方 App（而不是只看 `x-teleai-client-type` 判个「桌面端」），只能看平台侧后续表现；TLS 指纹、body 结构仍未对齐（见第三节末尾）。
- 桌面端那个 30 字符 `Authorization` 是什么没有查清（签名鉴权走的是 `x-token` + `x-superagent-signature`，它应该是网关侧的另一套凭据）。要完全一致得把抓到的原值填进 `authorization` 配置。
- 改动集中在三处：`lib/sign.mjs`（身份头、稳定标识、传输选择）、新增 `lib/h2fetch.mjs`、`test/` 与文档，全部以 [`docs/patches/opencode-teleagent-auth-0.2.3.patch`](patches/opencode-teleagent-auth-0.2.3.patch) 形式入库（基线 `v0.2.2`）。按目录安装后 `magpie plugin update` 不再覆盖它们；代价是上游发新版时要重新 `git am`、冲突手工解。
- 已在实机验证安装生效：`magpie plugin --json` 的 `loaded[].files` 全部指向 clone；经网关发 `teleagent/chat-pro` 得 200（1.69 s，prompt 17 / completion 3）。`xing4.1-preview` 那次返回 503「模型服务繁忙」是上游排队，不是插件问题。
- 传输层默认 h2 这一点只在代码层论证过：magpie 在加载插件**之前**就把 `globalThis.fetch` 换成了自己的包装（临时探针插件实测），所以 fork 里 `fetchImpl !== NATIVE_FETCH_AT_LOAD` 的守卫不会误判成「宿主注入 fetch」而退回 HTTP/1.1。没能打开插件 verbose 日志（见第五节），因此没有拿到「本次请求用了 h2」的日志行。

## 八、相关

- 排查过程与抓包套路：[TROUBLESHOOTING.md](TROUBLESHOOTING.md) 案例 2（调用端）、案例 3（任务数/对话数）、案例 4（一轮被算成两条对话）
- 条目备注：[catalog/opencode-teleagent-auth.json](../catalog/opencode-teleagent-auth.json) 的 `notes` ⑦ ⑧
