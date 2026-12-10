# @local/dsh-xing-video

DSH 插件：Xing-Video2.0 视频工坊（Host 工具 + Web 面板 + 配套 skill）。

## 结构

```
plugins/xing-video/
  package.json          # bundle 清单（dsh.bundle.patch + dsh.client）
  cordis.patch.yml      # 插入 xing-video 行
  index.js              # Host：工具、HTTP 路由、任务、下载
  client.js             # Web：侧栏入口 + 面板
  src/xing-api.js       # Xing-Video2.0 提交/查询/下载客户端
  src/task-store.js     # 任务持久化
  locale/               # 插件元数据（en / zh）
  docs/DETAIL.md        # 插件详情页
  skill/SKILL.md        # Agent skill（可选安装）
  icon.svg
```

## 安装（另一台电脑）

插件是纯 JS、无第三方依赖、无构建步骤，整个目录就是可分发包：

1. 把整个 `plugins/xing-video/` 目录复制到新电脑任意位置（不需要 `node_modules`）。
2. 在 DSH 里用 `plugin_manager install_bundle` 指向该目录的绝对路径，或 **Plugins → Add plugin** 选择该目录。
3. 新会话生效。打开左侧栏「视频工坊」→「设置」，在这台电脑上重新保存一次 API Key；凭据存在 DSH profile 里，不会跟着目录复制。
4. 可选：把 `skill/SKILL.md` 复制到工作区的 `.dsh/skills/xing-video/SKILL.md`（或对应 profile 的 skills 目录），让 agent 获得这套工具的使用说明。

> 已验证环境：DSH 0.2.2-rc.5（desktop profile）。插件使用 `ctx.tools`、`ctx.credentials`、`ctx.webServer`、`ctx.connection` 和 `sidebar.footer.action` slot；其他 0.2.x 版本未逐一验证，安装后请先打开面板和工具列表确认。

任务记录和视频默认存在 `$DSH_HOME/xing-video/`，属于本机数据；换电脑后不会自动迁移，需要的话手动复制该目录（`tasks.json` 里的本地路径是绝对路径，复制后旧任务可能只能重新下载，不能复用旧文件路径）。

## 配置

`cordis.patch.yml` 的 `config` 支持：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `baseUrl` | `https://api-maas.teleai.com.cn` | 网关地址 |
| `submitPath` | `/aipaas/mllm/v1/xingchenVideoGen/video-synthesis` | 提交路径 |
| `tasksPath` | `/v1/tasks` | 查询路径 |
| `model` | `Xing-Video2.1` | 提交模型名 |
| `pollIntervalMs` | `3000` | 轮询间隔 |
| `pollTimeoutMs` | `600000` | 单次 wait 超时 |
| `dataDir` | `$DSH_HOME/xing-video` | 任务与视频存放目录 |

API Key 以 DSH 凭据记录 `xing-video/api-key` 保存（`kind: api-key`），不写入配置，也不随插件目录分发。

## 开发

Host 侧只依赖 Node 内置模块与 `ctx` 服务，不 import `@deepseek-ai/*` 包；
Client 侧通过 `window.__ModuleLoader__.load` 注册，React 从模块表获取。

本地回归（不需要真实 Key）：

```bash
node tests/api-client.mjs      # 提交/查询/校验/404 备用路由
node tests/plugin-smoke.mjs    # mock 网关下的路由、工具、下载、Range
node tests/client-labels.mjs   # 客户端侧栏与面板文案渲染（含 locale 缺失回退）
```
