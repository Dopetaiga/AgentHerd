<div align="center">

<img src="docs/images/hero.webp" alt="AgentHerd: tell the pet, agents do the work on your computer" width="100%">

English · [简体中文](README.zh-CN.md)

[![macOS | Windows](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-111)](docs/spec/02-architecture.md) [![Desktop pet · Feishu / Lark optional](https://img.shields.io/badge/chat-desktop%20pet%20%2B%20optional%20Feishu%20%2F%20Lark-3370ff)](docs/spec/05-channels.md) [![ACP](https://img.shields.io/badge/protocol-ACP-6b5bd6)](https://agentclientprotocol.com) [![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)<br>
[![agent: Pi](https://img.shields.io/badge/agent-Pi-444)](https://github.com/earendil-works/pi) [![agent: Codex](https://img.shields.io/badge/agent-Codex-444)](https://github.com/openai/codex) [![agent: Claude Code](https://img.shields.io/badge/agent-Claude%20Code-444)](https://github.com/anthropics/claude-code) [![agent: Antigravity](https://img.shields.io/badge/agent-Antigravity-444)](https://antigravity.google) [![agent: ZCode](https://img.shields.io/badge/agent-ZCode-444)](https://github.com/william0wang/zcode-acp)

[An example](#an-example) · [What it does](#what-it-does) · [Agents](#agents) · [Get started](#get-started) · [Docs](#docs) · [Contributing](#contributing)

</div>

> **Status:** in active development. There is no release yet; run it from source.

AgentHerd is a desktop app that lets agents such as Pi, Codex, Claude Code, Antigravity and ZCode do work on your computer.

Click the pet in the corner of your screen to tell the Herder what you want. The Herder starts tasks, follows them and tells you the result in a sentence or two. Before a push, a message to someone else or a mass delete, it asks you.

## An example

1. You click the pet and say: "Fix the 401 on the login API, then open a PR."
2. The Herder starts a task, "Fix login 401", and has Codex work on a copy of shop-api.
3. When Codex wants to push the branch, a "Needs your OK" card appears in the conversation. You click Allow.
4. When it is done the pet hops and the Herder says: "Token expiry was read as milliseconds, not seconds. Fixed, with a test. PR #128 is open." Codex's own reply is one click away.

## What it does

### The Herder on your desktop

- **Click her to talk.** DeepSeek Chibi, Claude Chibi, Clawd or one of 14 anime figures sits in a corner of your screen. A click opens the conversation with the Herder, with task cards and approvals right there. Drop a file on her to hand it over.
- **See who is at work.** On the 牧场 (pasture) page the Herder and every task stand on a meadow, one animal per agent. A yellow bubble means it waits for you. Click one to read its report, answer its request or tell it something.
- **Connect your computers.** Add another computer on the 牧场 page with a link and six digits to compare. It gets a meadow of its own, so you see whether it is online. For now that is all: its tasks and memory stay on it. It needs a [sync server of yours](packages/sync-server/README.md), which carries only encrypted messages.
- **See what she is doing.** She reads a book while she thinks and hops when a reply arrives; a small dot above her for each running task shows which one waits for you.
- **Out of sight, still in the loop.** System notifications, an icon in the menu bar for status, and quiet hours at night.
- **Shortcuts.** Press ⇧⌘Space to chat from any app. Press ⇧⌘Y twice to allow the oldest request you can approve in the pet.

### Hand out work and follow it

- **The Herder keeps watch.** It picks the agent and model, follows progress, notices a stuck task, and tells you each result in its own words.
- **Tasks keep going.** Each task works on a copy of your project and is kept after it ends, so you can pick it up days later.
- **Away from your desk?** You can bind a Feishu or Lark bot in Settings, even while tasks run. Send work from your phone and receive new messages, reports and approval cards there. Earlier messages and cards stay on your computer.
- **You can see what happened.** The app shows every task's conversation, why the Herder took each step, and the tokens and cost of every request.

### It asks only when it must

- Local work goes through. A push, a pull request, a merge, a publish, a deploy, a message to someone or a mass delete asks you first, unless your request said to do it.
- Questions nobody answers close after an hour instead of nagging.
- Local only: the project runs no server. Keys and sign-ins stay in `~/.agentherd/secrets.json`.

### It watches the world around your work

- **Documents.** Ask the Herder to "write it up" and the task writes Markdown into `~/.agentherd/docs`. The app's Documents page lays it out like a Feishu document, with folders and pins, and every change is kept in Git.
- **A mailbox.** "Keep an eye on new issues in openai/codex." A GitHub repository, an RSS feed, a Hacker News search, your own script and timers are looked at by code on their own clock; only new things reach the Herder. What matters now reaches you now; the rest waits for a morning digest.
- **Your Feishu docs and calendar.** Sign in separately under App connections → Feishu tools. With the permissions you grant, tasks can read docs, sheets and calendars and write results to new docs. Binding the bot grants no tool access. Signing out of the tools keeps the bot connected.
- **Plugins.** Install Claude Code plugins and Gemini CLI extensions. You see what they run before you install.
- **Memory.** The Herder remembers what to call you, who you are, your projects, and what you corrected. You can see and edit it on the Memory page.

## Agents

| Agent | Where it comes from | Whose models |
|---|---|---|
| Pi | Comes with the app | The model services you add in the app |
| Codex | Comes with the app; takes tasks on GPT models | The model services you add in the app |
| Claude Code | Your own `claude`, or a download on the **Agent** page | Your own Anthropic-style model service |
| Antigravity | Your own `agy`, only when you ask for it | The models of your Google account |
| DeepSeek Harness | Your own DSH desktop app, only when you ask for it | The models you set up in DSH |
| ZCode | Your own `zcode-acp` bridge (`zcode-acp-server` 0.95.1+), only when you ask for it | The models of your ZCode account |
| Qwen Code | Your own `qwen` (npm `@qwen-code/qwen-code`), only when you ask for it | The model you set up in Qwen Code |
| Oh My Pi | Your own `omp`, only when you ask for it | The model you set up in Oh My Pi |

They all speak [Agent Client Protocol](https://agentclientprotocol.com). When a task is eligible for automatic fallback after a first-turn failure, the Herder tries the next model. ZCode, Qwen Code and Oh My Pi never take over other agents' tasks. If one fails to start or reopen a task, AgentHerd stops instead of sending your work and history to another agent.

To use ZCode, sign in to ZCode and install the bridge with `npm install -g zcode-acp-server`. Start with `/run zcode <dir> <task>`, which needs no AgentHerd model service, or name ZCode in a request to a Herder with a configured model. AgentHerd verifies `build` mode and handles the approval requests ZCode forwards. ZCode's built-in reads, including reads outside the workspace, and harmless commands such as `ls` and `echo` were observed to run without asking AgentHerd. See the [ZCode evidence record](openspec/changes/support-zcode-acp/evidence/qualification.md) for the tested setup and limits.

To use Oh My Pi, set up `omp` on your PATH or set `AGENTHERD_OMP` to its executable. Start with `/run omp <dir> <task>` or say `Use Oh My Pi to fix the build`. The profile uses read, glob, grep and bash for local work. File changes use shell commands. Through AgentHerd’s MCP server, Oh My Pi can report progress and use connected tools under the usual approval rules.

To use Qwen Code, set up your account and model in `qwen`. Start with `/run qwen <dir> <task>` or tell the Herder `Use Qwen Code for this task: fix the build` (`Qwen` also works). To continue, reply to the task's notice or tell the Herder `Continue <task ID>`. For an open task, you can start a relay yourself with `/relay <task>`.

## Get started

The desktop app needs macOS or Windows, Node 22.18+ and pnpm. Feishu and Lark are optional.

```bash
pnpm install
pnpm --filter @agentherd/desktop fetch-agents   # from source: download Pi and Codex
pnpm --filter @agentherd/desktop start
```

On first run, choose what the Herder calls you and pick a figure. You can skip the Feishu bot step. Add a model service and choose the Herder's model. You can import settings from Claude Code, Codex or CC Switch, or sign in with a ChatGPT, Claude or Copilot subscription.

Click the pet to chat and approve ordinary requests. Some actions still need confirmation in a bound chat. If you turn the pet off, tasks keep running. Turn it back on in Settings → Show desktop pet to continue the conversation.

<details>
<summary>Windows, packaging, development and the command line</summary>

- **Windows:** run the same commands in PowerShell. Closing the window keeps AgentHerd connected in the system tray; right-click the tray icon to quit. There is no Windows installer yet.
- **macOS packaging:** `pnpm --filter @agentherd/desktop package:mac` builds `AgentHerd.app` and an unsigned `.dmg`. The packaged app includes Pi and Codex.
- **UI development:** `pnpm --filter @agentherd/desktop dev` for live reload.
- **Command line only.** The example below uses a Feishu or Lark bot for chat. Skip the first command if you already bound one or only want to start the local host. The standalone `run` command still requires a bot.

```bash
node packages/cli/bin/agentherd.ts setup feishu                                # scan the QR code with Feishu
node packages/cli/bin/agentherd.ts model add deepseek --models deepseek-flash   # reads the key from stdin
node packages/cli/bin/agentherd.ts model use herder deepseek/deepseek-flash
node packages/cli/bin/agentherd.ts start
```

Run one task with `run --profile pi /tmp/demo "Create out.txt containing hello"`, and see recent decisions with `status`.

</details>

## Docs

[Product](docs/spec/01-product.md) · [Architecture](docs/spec/02-architecture.md) · [Agents](docs/spec/03-agents.md) · [Herder](docs/spec/04-herder.md) · [Channels](docs/spec/05-channels.md) · [Security](docs/spec/06-security.md) · [ADRs](docs/adr/README.md) · [References](docs/references.md) · [AGENTS.md](AGENTS.md)

## Contributing

For a new feature (`feat`), open a [Feature Issue](https://github.com/zszz3/AgentHerd/issues/new?template=feature.yml) first. Wait for a maintainer or project collaborator to explicitly approve it in the issue before you start development or open a PR.

Bug fixes (`fix`), documentation (`docs`) and other changes that do not add a feature are exempt. See the [contribution guide](CONTRIBUTING.md).

## License

AgentHerd is under the [MIT License](LICENSE).

<sub>The Herder's loop is a fork of [Pi](https://github.com/earendil-works/pi)'s agent loop (MIT, [`packages/herder-loop`](packages/herder-loop/UPSTREAM.md)). Its context management uses [acp-kernel](https://github.com/ranxianglei/acp-kernel) from [billion-context](https://github.com/ranxianglei/billion-context) (MIT plus an attribution term), copied into [`packages/context-kernel`](packages/context-kernel/UPSTREAM.md). See [References](docs/references.md). The desktop pet's figures come from community Codex pets: DeepSeek Chibi and Claude Chibi drawn by ZipZipPipe from [llm-pet](https://github.com/savanna0425/llm-pet), Clawd plus twelve anime figures from [awesome-codex-pet](https://github.com/legeling/awesome-codex-pet), and two pixel figures from [Petdex](https://petdex.dev). They are not under the MIT License and may not be used commercially; the characters belong to their original works. Every figure's maker, terms and link are in the [notice](apps/desktop/src/renderer/src/pet/figures/NOTICE.md).</sub>
