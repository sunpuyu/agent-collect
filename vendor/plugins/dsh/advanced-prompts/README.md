# dsh-advanced-prompts（高级提示词二级菜单）

给 DSH 输入框加一个二级选择菜单：输入 `/role-prompts`（或点输入框左下 `+` / 输入 `/` 后在指令列表里选「高级提示词」），
弹出第二级列表，列出 11 条角色化高级提示词（`in-your-own-words` 对齐开场排在首位）；点某一条，就把该提示词**填进输入框**
（已有文字时追加在末尾；打开菜单的 `/` 触发符会被自动去掉），不直接发送。

机制与 `/free-search-engine` 的二级菜单完全相同：`ctx.commandUi.register({ ui: { kind: 'popupSelect', options, onSelect } })`。
`onSelect` 通过 `ctx.sessions.scope(sessionId)` → `ctx.conversation.input.for(actx)` 拿到当前会话输入机，
`setDraft(...)` 写入草稿、`focus()` 聚焦。

## 文件

- `client.template.js`：客户端模板，`__PROMPTS__` 为占位符。
- `tools/build-prompts.mjs`：解析 markdown → 生成 `client.js`。
- `prompts.md`：默认提示词源（11 条）。
- `client.js`：**生成产物**，不要手改。
- `index.js` / `cordis.patch.yml`：宿主半与 bundle 补丁（宿主无逻辑）。

## 更新提示词

编辑 `prompts.md`（或你自己的合集 md），然后：

```powershell
node tools/build-prompts.mjs                 # 用自带 prompts.md
node tools/build-prompts.mjs "C:\Users\sunpu\Downloads\AI高级提示词合集.md"   # 用你的 live 文件
```

重新加载 / 重装插件后生效。markdown 约定：`## N. 名称` 段，正文取该段第一条 `> ` 引用行
（`## 附：…` 段取 `**提示词原文**：` 行），`**适用场景**：` 行作为二级菜单里的灰色说明。

## 安装

由 agent-collect 管理（`ac install dsh-advanced-prompts --apply`），或 DSH 插件页从本地目录安装。
要求 DSH 0.3.x（commandUi popupSelect + conversation.input）。
