# agent-collect

我的智能体工具清单。自研的留源码，开源的只记一条安装链接——换电脑不用再到处翻目录。

## 一键恢复

```powershell
git clone git@github.com:sunpuyu/agent-collect.git
cd agent-collect
node tools/ac/ac.mjs doctor            # 环境自检
node tools/ac/ac.mjs install --all --apply   # 全部装好；cc-switch 弹窗确认一下
```

常用命令：

| 命令 | 作用 |
| --- | --- |
| `ac list` | 看清单：中文说明、谁管、装没装 |
| `ac plan --all` | 干跑，看会做什么 |
| `ac install <id>` | 装单个 |
| `ac install --all --apply` | 全装 |
| `ac export` | 只生成导入文件，不动配置 |
| `ac doctor` | 自检 |
| `ac status` | 清单 vs 本机对账 |
| `ac readme` | 重新生成本文件 |

（把 `node tools/ac/ac.mjs` 简写成 `ac`：`npm link` 或加个别名都行。）

## 收录清单

| 工具 | 类型 | 谁管安装 | 来源 | 说明 |
| --- | --- | --- | --- | --- |
| [Xing Video MCP](catalog/xing-video-mcp.json) | MCP | cc-switch | 自研 | 星火视频模型的通用 MCP 服务，任意支持 MCP 的客户端都能调文生视频。 |
| [Xing 视频工坊](catalog/dsh-xing-video.json) | 插件（dsh） | agent-collect | 自研 | 在 DSH 里直接生成视频：聊天里的 5 个工具 + 独立 Web 面板 + 配套 skill。 |
| [Understand Anything](catalog/understand-anything.json) | 插件（claude） | 手动 | [Egonex-AI/Understand-Anything](https://github.com/Egonex-AI/Understand-Anything) | 多智能体扫一遍代码库，生成可交互的知识图谱，用来快速读懂陌生项目。 |
| [Anthropic 官方文档技能包](catalog/anthropic-docs-skills.json) | Skill | cc-switch | [anthropics/skills](https://github.com/anthropics/skills) | Word / PDF / PPT / Excel 四类文档的读取、生成与校验，Anthropic 官方维护。 |
| [PPT Master](catalog/ppt-master.json) | Skill | cc-switch | [hugohe3/ppt-master](https://github.com/hugohe3/ppt-master) | 把文档、网页、PDF 转成能在 PowerPoint 里继续编辑的原生 PPTX。 |

「谁管安装」的含义：`cc-switch` = 装完出现在 cc-switch 的 MCP / Skills 面板里，日常开关和更新都在那边；`agent-collect` = cc-switch 管不了（比如 DSH 插件），只能由 `ac` 写；`手动` = 需要执行官方 CLI。

## 目录约定

```
catalog/   一条一个 JSON：来源链接 + 中文说明 + 安装方式（唯一事实源）
vendor/    自研源码，全量保留
tools/ac/  安装器，零依赖
docs/      设计与新增条目的说明
```

开源项目**不入库**，只记 `owner/repo` + 子目录 + ref。新增条目的流程见 [docs/ADDING.md](docs/ADDING.md)，整体设计见 [docs/DESIGN.md](docs/DESIGN.md)。

## 安全

- 清单里只有 `${env:NAME}` 占位符，密钥在 `~/.agent-collect/.env` 或系统环境变量里。
- `~/.agent-collect/out/` 里的深链和 `mcp-servers.json` 含真实密钥，不要分享、不要提交。
- cc-switch 会把 MCP 的 env 明文存在它自己的数据库和各客户端配置里，这是它的既有行为。
