<div align="center">

<img src="docs/images/hero.zh-CN.webp" alt="AgentHerd：跟桌宠说一句，Agent 在你的电脑上做完" width="100%">

[English](README.md) · 简体中文

[![macOS | Windows](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-111)](docs/spec/02-architecture.md) [![Desktop pet · Feishu / Lark optional](https://img.shields.io/badge/chat-desktop%20pet%20%2B%20optional%20Feishu%20%2F%20Lark-3370ff)](docs/spec/05-channels.md) [![ACP](https://img.shields.io/badge/protocol-ACP-6b5bd6)](https://agentclientprotocol.com) [![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)<br>
[![agent: Pi](https://img.shields.io/badge/agent-Pi-444)](https://github.com/earendil-works/pi) [![agent: Codex](https://img.shields.io/badge/agent-Codex-444)](https://github.com/openai/codex) [![agent: Claude Code](https://img.shields.io/badge/agent-Claude%20Code-444)](https://github.com/anthropics/claude-code) [![agent: Antigravity](https://img.shields.io/badge/agent-Antigravity-444)](https://antigravity.google) [![agent: ZCode](https://img.shields.io/badge/agent-ZCode-444)](https://github.com/william0wang/zcode-acp)

[一个例子](#一个例子) · [能做什么](#能做什么) · [支持的 Agent](#支持的-agent) · [开始使用](#开始使用) · [文档](#文档) · [参与贡献](#参与贡献)

</div>

> **状态：** 正在开发，还没有发布版本，请从源码运行。

AgentHerd 是一个桌面 App，让 Pi、Codex、Claude Code、Antigravity 和 ZCode 这些 Agent 在你的电脑上替你干活。

点一下桌面角上的桌宠，就能跟「主管」说要做什么。主管开任务、盯进度，做完用一两句话告诉你；推代码、对外发消息、一次删很多文件之前，会先问你。

## 一个例子

1. 你点一下桌宠，说：「修一下登录接口的 401，修好开个 PR」。
2. 主管开一个任务「修登录 401」，让 Codex 在 shop-api 的副本里改。
3. Codex 要推送分支时，对话里出现一张「等你确认」卡片，你点了「同意」。
4. 做完桌宠跳一下，主管说：「token 过期时间把秒当成了毫秒，改好了，加了测试，PR #128 已经开好」。Codex 的原话点一下就能看。

## 能做什么

### 桌面上的主管

- **点她就能说话。** 大肥鱼、Claude 娘、Clawd 或另外 14 个动漫形象浮在桌面一角。点一下就是和主管的对话，任务卡、要你同意的事都在里面；文件拖到她身上，就交给主管处理。
- **一眼看到谁在干活。** 「牧场」页里，主管和每个任务都站在一块草地上，不同的 Agent 是不同的小动物。冒黄色气泡的在等你。点一只，就能看它的汇报、批准请求，或者直接跟它说一句。
- **把几台电脑连起来。** 在「牧场」页用一个链接加上另一台电脑，两边核对六位数字就好。它会有自己的一块草地，在不在线一眼能看到。目前只做到这里，它的任务和记忆还留在它自己那边。需要一台[你自己的同步服务器](packages/sync-server/README.zh-CN.md)，经过它的消息都是加密的。
- **看她就知道在干什么。** 她在想时捧着书、头上冒「…」，回复到了会跳一下；头顶每个在跑的任务一个小圆点，哪个在等你一眼就看得出。
- **不在眼前也知道。** 有事会弹系统通知，菜单栏的图标能看状态，晚上可以设免打扰。
- **快捷键。** 在任何应用里按 ⇧⌘空格 直接跟她说话，按两下 ⇧⌘Y，批准最早一条可在桌宠处理的普通请求。

### 派活和跟进

- **主管替你盯着。** 它挑合适的 Agent 和模型，盯进度，任务卡住了会发现，做完用自己的话告诉你。
- **任务能接着做。** 每个任务在项目的副本里干活，做完也保留，过几天还能接着说。
- **人不在电脑前也行。** 随时可以在「设置」里绑定飞书或 Lark 机器人，正在跑的任务不会中断。绑定后，你可以在手机上派活，接收新消息、任务报告和审批卡片。之前的消息和卡片留在电脑上。
- **做了什么都看得到。** App 里能看到每个任务的完整对话、主管每一步的理由，以及每次请求用了多少 token、花了多少钱。

### 只在必须时问你

- 本地的改动直接放行。推送、开或合并 PR、发布、部署、替你给别人发消息、一次删一大片文件，都会先问你；你在任务里明说过要做的，就不再问。
- 没人回的问题一小时后自动收起，不会一直催。
- 只在本机运行，项目方不提供也不运行任何服务器。Key 和登录凭据存在 `~/.agentherd/secrets.json`。

### 替你盯着外面

- **文档。** 让主管把结果「写成一篇文档」，任务就写成 Markdown 放在 `~/.agentherd/docs`。App 的「文档」页像飞书文档那样排版，能分文件夹、置顶，每次改动都用 Git 留版本。
- **信箱。** 比如「盯一下 openai/codex 的新 issue」。GitHub 仓库、RSS、Hacker News 搜索、你自己写的脚本，还有定时的事，都由代码按时去看，有新东西才交给主管。要紧的马上告诉你，其余的留到早上汇总。
- **飞书文档和日程。** 在「应用连接 → 飞书工具」单独登录并按需授权，任务就能读取文档、表格和日历，把结果写成新文档。绑定机器人不会授予工具权限，退出工具登录也不会断开机器人。
- **插件。** 能装 Claude Code 插件和 Gemini CLI 扩展。装之前先给你看它会运行什么。
- **记忆。** 主管记得怎么称呼你、你是做什么的、你的项目，也记得你纠正过它的地方。在「记忆」页能看能改。

## 支持的 Agent

| Agent | 从哪来 | 用谁的模型 |
|---|---|---|
| Pi | 随 App 一起装 | 你在 App 里加的模型服务 |
| Codex | 随 App 一起装，GPT 模型的任务交给它 | 你在 App 里加的模型服务 |
| Claude Code | 用你电脑上的 `claude`；没有的话在「Agent」页下载 | 你自己的 Anthropic 接口服务 |
| Antigravity | 用你自己装的 `agy`，你点名时才用 | 你 Google 账号里的模型 |
| DeepSeek Harness | 用你自己装的 DSH 桌面版，你点名时才用 | 你在 DSH 里配好的模型 |
| ZCode | 用你自己装的 `zcode-acp` 桥（`zcode-acp-server` 0.95.1 或更新），你点名时才用 | 你 ZCode 账号里的模型 |
| Qwen Code | 用你自己装的 `qwen`（npm `@qwen-code/qwen-code`），你点名时才用 | 你在 Qwen Code 里配好的模型 |
| Oh My Pi | 用你自己装的 `omp`，你点名时才用 | 你在 Oh My Pi 里配好的模型 |

它们都通过 [Agent Client Protocol](https://agentclientprotocol.com) 运行。任务第一轮出错时，如果可以自动换模型，主管会试下一个。ZCode、Qwen Code 和 Oh My Pi 不会自动接手其他 Agent 的任务。如果它们无法启动或恢复任务，AgentHerd 会停下来，不会把你的任务和历史对话转交给其他 Agent。

先登录 ZCode，再用 `npm install -g zcode-acp-server` 安装桥。用 `/run zcode <dir> <task>` 可以直接跑，不用给 AgentHerd 配模型服务；也可以给主管配好模型，再请它用 ZCode 跑。AgentHerd 会确认会话处于 `build` 模式，并处理 ZCode 转来的审批请求。实测 ZCode 的内置读取工具（包括读取工作区外的文件）和 `ls`、`echo` 这类无害命令不会向 AgentHerd 请求审批。测试环境和覆盖范围见 [ZCode 验证记录](openspec/changes/support-zcode-acp/evidence/qualification.md)。

把 `omp` 加入 PATH，或用 `AGENTHERD_OMP` 指定可执行文件路径。用 `/run omp <dir> <task>` 直接运行，或说「用 omp 修复构建」。本地工具限于 read、glob、grep 和 bash，文件修改通过命令执行。Oh My Pi 可以通过 AgentHerd 的 MCP 服务汇报进度、使用已连接的工具，操作沿用现有审批规则。

先在 `qwen` 里配好账号和模型。用 `/run qwen <dir> <task>` 可以直接跑，也可以对主管说「用 Qwen Code 查一下今天南京的天气」（可简称 Qwen）。要继续任务，直接回复任务通知，或对主管说「继续 <任务 ID>」。任务还开着时，你也可以自己用 `/relay <task>` 接通它。

## 开始使用

桌面端需要 macOS 或 Windows、Node 22.18+ 和 pnpm。没有飞书或 Lark 账号也能用。

```bash
pnpm install
pnpm --filter @agentherd/desktop fetch-agents   # 从源码运行时，下载 Pi 和 Codex
pnpm --filter @agentherd/desktop start
```

第一次打开时，告诉主管怎么称呼你，选好形象。到「飞书机器人」这一步，可以点「跳过绑定」。接下来添加模型服务，给主管选模型。可以导入 Claude Code、Codex 或 CC Switch 里的配置，也可以用 ChatGPT、Claude 或 Copilot 等订阅账号登录。

点一下桌宠就能跟主管聊天、处理普通审批。有些操作仍需在已绑定的聊天应用里确认。关掉桌宠后，任务会继续跑。在「设置」里重新打开「显示桌宠」，就能接着聊。

<details>
<summary>Windows、打包、开发和命令行</summary>

- **Windows：** 在 PowerShell 里运行同样的命令。关掉窗口后 AgentHerd 收进系统托盘，保持连接；彻底退出要右键托盘图标。暂时没有 Windows 安装包。
- **macOS 打包：** `pnpm --filter @agentherd/desktop package:mac` 打出 `AgentHerd.app` 和 `.dmg`（暂未签名）。打包版自带 Pi 和 Codex。
- **开发界面：** `pnpm --filter @agentherd/desktop dev` 热重载。
- **只用命令行。** 下面的示例通过飞书或 Lark 机器人聊天。如果已经绑定，或只想启动本机服务，可以跳过第一条命令。单独用 `run` 跑任务仍需绑定机器人。

```bash
node packages/cli/bin/agentherd.ts setup feishu                                # 用飞书扫码
node packages/cli/bin/agentherd.ts model add deepseek --models deepseek-flash   # 从标准输入读取 Key
node packages/cli/bin/agentherd.ts model use herder deepseek/deepseek-flash
node packages/cli/bin/agentherd.ts start
```

直接跑一个任务：`run --profile pi /tmp/demo "Create out.txt containing hello"`；看最近的决定：`status`。

</details>

## 文档

[产品](docs/spec/01-product.md) · [架构](docs/spec/02-architecture.md) · [Agent](docs/spec/03-agents.md) · [主管](docs/spec/04-herder.md) · [渠道](docs/spec/05-channels.md) · [安全](docs/spec/06-security.md) · [ADR](docs/adr/README.md) · [参考项目](docs/references.md) · [AGENTS.md](AGENTS.md)

## 参与贡献

新增功能（`feat`）必须先提交 [Feature Issue](https://github.com/zszz3/AgentHerd/issues/new?template=feature.yml)，等维护者或项目协作者在 Issue 中明确同意后，才能开始开发或提交 PR。

Bug 修复（`fix`）、文档完善（`docs`）等不涉及新增功能的改动不受此限制。详见[贡献指南](CONTRIBUTING.md)。

## 许可证

AgentHerd 使用 [MIT 许可证](LICENSE)。

<sub>主管的循环 fork 自 [Pi](https://github.com/earendil-works/pi) 的 agent loop（MIT，[`packages/herder-loop`](packages/herder-loop/UPSTREAM.md)）。上下文管理用的是 [billion-context](https://github.com/ranxianglei/billion-context) 的 [acp-kernel](https://github.com/ranxianglei/acp-kernel)（MIT，另加一条署名条款），代码复制在 [`packages/context-kernel`](packages/context-kernel/UPSTREAM.md)。详见[参考项目](docs/references.md)。桌宠形象来自社区的 Codex 宠物：大肥鱼和 Claude 娘由画师 ZipZipPipe 绘制，来自 [llm-pet](https://github.com/savanna0425/llm-pet)；Clawd 和 12 个动漫形象来自 [awesome-codex-pet](https://github.com/legeling/awesome-codex-pet)；高松灯和若叶睦来自 [Petdex](https://petdex.dev)。它们不在 MIT 许可证范围内，不可商用，角色版权归原作。每个形象的作者、授权和原图链接见[说明](apps/desktop/src/renderer/src/pet/figures/NOTICE.md)。</sub>
