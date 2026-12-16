# xing-video-mcp

Xing-Video2.0（模型 `Xing-Video2.1`）的本地 stdio MCP server。支持文生视频、首帧、尾帧、首尾帧，提交任务后可轮询状态并自动把 MP4 下载到本地。

**API Key 的处理方式**：由 MCP 客户端在 server 配置的 `env` 中写入 `XING_VIDEO_API_KEY`，客户端启动 server 进程时把它注入到进程环境变量；server 只在请求时读取，既不接受 key 作为工具参数，也不会把 key 写进日志或返回给模型。

```
MCP 客户端配置 env.XING_VIDEO_API_KEY
        │  spawn 时注入
        ▼
server 进程 process.env.XING_VIDEO_API_KEY
        │
        ▼
Authorization: Bearer <key>  →  api-maas.teleai.com.cn
```

## 工具

| 工具 | 作用 | 计费 |
|---|---|---|
| `xing_video_generate` | 提交生成任务，返回 `taskId` | 提交即计费 |
| `xing_video_status` | 查询任务状态（`PENDING` / `RUNNING` / `SUCCEEDED` / `FAILED`） | 免费 |
| `xing_video_wait` | 轮询直到结束，成功后自动下载 MP4（默认最长 60 秒） | 免费（下载不计费） |
| `xing_video_download` | 单独下载已成功任务，可 `overwrite` | 免费 |
| `xing_video_list` | 列出本机任务记录，可刷新未结束任务 | 免费 |
| `xing_video_key_status` | 检查 key 是否注入、来源、base URL、数据目录 | 免费 |

`xing_video_generate` 参数：

| 参数 | 默认 | 说明 |
|---|---|---|
| `prompt` | 必填 | 中文 ≤2500 字，非中文 ≤5000 字符 |
| `first_frame_url` | — | 公网 http(s) 图片 URL |
| `last_frame_url` | — | 公网 http(s) 图片 URL；**当前服务端有缺陷，见下** |
| `resolution` | `720P` | `720P` / `480P` |
| `ratio` | `16:9` | 仅纯文本生效；有帧图片时由服务自动适配 |
| `duration` | `5` | 5–15 秒 |
| `seed` | — | `-1` 或 0–2147483647 |
| `prompt_extend` | `true` | 模型扩写 prompt |
| `watermark` | `false` | 水印 |

## 安装

需要 Node.js ≥ 20.11。仓库里已经带了打包好的单文件 `dist/index.mjs`（约 1.4 MB，MCP SDK 和 zod 都已打进文件），**不需要 `npm install`，复制这一个文件就能用**：

```powershell
mkdir C:\tools\xing-video-mcp
copy mcp\xing-video-mcp\dist\index.mjs C:\tools\xing-video-mcp\index.mjs
```

入口文件绝对路径：

```
C:/Users/<you>/.../mcp/xing-video-mcp/dist/index.mjs
```

改代码后从源码重建（开发时需要）：

```powershell
cd mcp/xing-video-mcp
npm install
npm run build
```

`npm install` 只安装开发依赖（SDK、zod、esbuild）；运行 `dist/index.mjs` 不需要 `node_modules`。

## 客户端配置

所有客户端的共同点：在 server 条目里写 `env`，key 不要出现在 `args` 或工具参数里。

### Claude Code

```powershell
claude mcp add xing-video --env XING_VIDEO_API_KEY=sk-... -- node "C:/path/to/xing-video-mcp/dist/index.mjs"
```

或在项目的 `.mcp.json`：

```json
{
  "mcpServers": {
    "xing-video": {
      "command": "node",
      "args": ["C:/path/to/xing-video-mcp/dist/index.mjs"],
      "env": { "XING_VIDEO_API_KEY": "sk-..." }
    }
  }
}
```

> `.mcp.json` 是项目级文件，可能被提交到 git；可用客户端支持的 `${VAR}` 展开，或改用用户级配置。

### Claude Desktop

编辑 `%APPDATA%\Claude\claude_desktop_config.json`（macOS：`~/Library/Application Support/Claude/claude_desktop_config.json`）：

```json
{
  "mcpServers": {
    "xing-video": {
      "command": "node",
      "args": ["C:/path/to/xing-video-mcp/dist/index.mjs"],
      "env": { "XING_VIDEO_API_KEY": "sk-..." }
    }
  }
}
```

### Codex

编辑 `~/.codex/config.toml`：

```toml
[mcp_servers.xing-video]
command = "node"
args = ["C:/path/to/xing-video-mcp/dist/index.mjs"]
env = { XING_VIDEO_API_KEY = "sk-..." }
```

### Cursor

`~/.cursor/mcp.json` 或项目内 `.cursor/mcp.json`：

```json
{
  "mcpServers": {
    "xing-video": {
      "command": "node",
      "args": ["C:/path/to/xing-video-mcp/dist/index.mjs"],
      "env": { "XING_VIDEO_API_KEY": "sk-..." }
    }
  }
}
```

### VS Code（GitHub Copilot）

`.vscode/mcp.json`：

```json
{
  "servers": {
    "xing-video": {
      "type": "stdio",
      "command": "node",
      "args": ["C:/path/to/xing-video-mcp/dist/index.mjs"],
      "env": { "XING_VIDEO_API_KEY": "sk-..." }
    }
  }
}
```

### magpie

用 magpie 的 CLI 一条命令装进 Library 并同步给勾选的 agent（密钥用 `${NAME}` 引用透传，不写真实值）：

```powershell
magpie library mcp add xing-video agents=claude,codex,dsh env=XING_VIDEO_API_KEY=${XING_VIDEO_API_KEY} -- node C:/path/to/xing-video-mcp/dist/index.mjs
```

或在 magpie GUI「Library › MCP」里新增，填**单个 server 对象**：没有 `mcpServers` 外壳，多一个 `"type": "stdio"`。

```json
{
  "type": "stdio",
  "command": "node",
  "args": ["C:/path/to/xing-video-mcp/dist/index.mjs"],
  "env": { "XING_VIDEO_API_KEY": "${XING_VIDEO_API_KEY}" }
}
```

> `args` 必须指到 `dist/index.mjs` 文件本身，只写到 `xing-video-mcp` 目录会启动失败。magpie 会把这条配置同步给它管理的各个客户端（Claude Code、Codex、DSH 等），所以只需维护这一份。`${XING_VIDEO_API_KEY}` 由 agent 运行时从自己的环境解析，需先把真实 key 放进系统环境变量。

### DSH

DeepSeek Harness 本身是 MCP 客户端：在其 MCP server 条目中配置同样的 `command` / `args` / `env` 即可。DSH 用户也可以继续用原生插件（`plugins/xing-video`），两者不冲突。

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `XING_VIDEO_API_KEY` | — | 主 key，客户端 `env` 注入 |
| `TELEAI_API_KEY` | — | 别名，两者都没有时才读 key 文件 |
| `XING_VIDEO_KEY_FILE` | — | key 文件路径，也可用启动参数 `--key-file <path>` |
| `XING_VIDEO_BASE_URL` | `https://api-maas.teleai.com.cn` | 网关地址 |
| `XING_VIDEO_MODEL` | `Xing-Video2.1` | 模型名 |
| `XING_VIDEO_DATA_DIR` | `~/.xing-video-mcp` | `tasks.json` 所在目录 |
| `XING_VIDEO_OUTPUT_DIR` | `<DATA_DIR>/videos` | MP4 输出目录 |
| `XING_VIDEO_POLL_SECONDS` | `5` | 轮询间隔（2–60） |

key 解析顺序：`XING_VIDEO_API_KEY` → `TELEAI_API_KEY` → `--key-file` / `XING_VIDEO_KEY_FILE`。key 文件内容可带换行或引号，会被 trim。

不想把 key 写进 MCP 配置时，用 key 文件：

```json
"args": ["C:/path/to/xing-video-mcp/dist/index.mjs", "--key-file", "C:/Users/you/.xing-video-mcp/key"]
```

并把该文件权限收紧（Windows：仅当前用户可读；Linux/macOS：`chmod 600`）。

## 使用

配置好后直接对 agent 说：

- “用 Xing-Video 生成一段 5 秒的猫咪奔跑视频，480P”
- “查一下任务 `<taskId>` 好了没，好了下载下来”
- “列出我最近生成的视频”

典型流程：`xing_video_generate` → `xing_video_wait`（或 `xing_video_status`）→ 本地文件（默认在 `~/.xing-video-mcp/videos/<taskId>.mp4`）。

`xing_video_wait` 超时不会重新提交，只返回当前状态；继续用同一个 `task_id` 再调用即可。客户端取消请求会通过 abort signal 停止等待。

## 安全

- key 只用于 `Authorization: Bearer`，不进入工具参数、不写日志、不回显给模型。
- 日志全部走 stderr（stdout 只承载 MCP 协议），并对 `sk-...`、`Bearer ...` 做脱敏。
- 生成的 `tasks.json` 只保存任务元数据和本地路径，不保存 key。
- MCP 配置里的 key 是本地明文，注意文件权限；泄露后请在 TeleAI 控制台轮换。
- 本 server 只连接 `XING_VIDEO_BASE_URL`（默认官方网关），不接受工具参数里的任意 URL 下载。

## 计费与已知问题

- `xing_video_generate` 每提交一次都会计费；同一个提示词不要重复提交，用 `task_id` 继续查询。
- **尾帧缺陷（2026-12-09 确认）**：传 `last_frame_url`（尾帧或首尾帧）时服务端返回 `InternalError` / `算法回调数据处理异常`，多种分辨率、时长、路由均复现，且可能已计费。工具会提前返回 warning；除非服务端修复，否则建议只用纯文本或首帧。

## 测试

运行测试需要先安装开发依赖（运行 `dist/index.mjs` 不需要）：

```powershell
cd mcp/xing-video-mcp
npm install
npm test
```

测试覆盖：请求体构造与校验、404 备用路由、任务查询字段映射、下载 401 重试、MCP `tools/list`、key 注入/别名/key 文件、生成→等待→下载、尾帧 warning、无效图片 URL 拦截、失败任务、无 key 提示、超时行为。集成测试使用 mock 网关，不会调用真实付费接口。

## 目录

```
mcp/xing-video-mcp/
├── dist/index.mjs    已打包的单文件入口（零运行依赖）
├── src/
│   ├── index.js      stdio 入口（读取 env → 启动 transport）
│   ├── server.js     MCP server 与 6 个工具
│   ├── studio.js     提交/轮询/下载编排
│   ├── xing-api.js   Xing-Video API 客户端
│   ├── config.js     env / key 文件解析
│   ├── store.js      本地任务记录
│   ├── version.js    版本号
│   ├── redact.js     日志脱敏
│   └── logger.js     stderr 日志
├── scripts/build.mjs esbuild 打包脚本
├── test/             mock 网关 + 单元/集成测试
└── examples/         各客户端配置示例
```

## 设计参考

工具拆分（generate / status / wait / download / list）和“key 走启动环境变量”的做法参考了成熟的开源视频 MCP：

- [MiniMax-AI/MiniMax-MCP-JS](https://github.com/MiniMax-AI/MiniMax-MCP-JS)：环境变量提供 key，视频工具返回 task，再查询/下载
- [MiniMax-AI/MiniMax-MCP](https://github.com/MiniMax-AI/MiniMax-MCP)：官方 Python 版，异步任务模式
- [runapi-ai/kling-mcp](https://github.com/runapi-ai/kling-mcp)：聚焦生成 + 轮询异步结果
- [mindstone/mcp-servers 的 Kling connector](https://github.com/mindstone/mcp-servers/tree/ba53d8adb24154c654b4142b50ffeef6b06f3087/connectors/kling)：任务管理式工具设计
- [holocode-ai/gemini-mcp](https://github.com/holocode-ai/gemini-mcp)：Veo 文生/图生视频参数组织

## License

MIT
