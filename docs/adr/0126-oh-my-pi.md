# ADR 0126: Oh My Pi uses the owner's local installation

- Status: Proposed
- Date: 2026-12-20
- Related: [Issue #261](https://github.com/zszz3/AgentHerd/issues/261), [ADR 0125](0125-qwen-code-the-owners-own-install.md)

## Context

Oh My Pi (OMP) has a native ACP server and its own model settings. It is separate from
the bundled Pi agent. A task sent to OMP can use a different account.

## Decision

Use the owner's installation only on explicit request. Apply the same selection, continuation,
relay and recovery rules as Qwen Code. Keep the bundled Pi profile and automatic routing unchanged.

Start OMP with `--mode acp --approval-mode always-ask --no-tools --tools read,glob,grep,bash`.
Use shell commands for changes. Disable MCP for this profile. The ACP session mode named
`default` does not confirm the approval policy, so the launch argument sets that policy.

## Evidence and limits

On Windows with OMP 19.4.8 and a local mock model, the native write tool returned a denial
without sending an ACP request. With the restricted tool list the model saw only the four
listed tools. Reading a workspace file ran without a request. A shell redirect sent
`session/request_permission` with the command in `rawInput.command`. Selecting `reject_once`
left the target absent. Selecting `allow_once` on a separate request created its target.
The host's connection check opened a session without a prompt.
With the real CLI, a local mock model and the fake channel in observe mode, the task runner
showed the command on the approval card. Denying it prevented the write and allowing a
separate command created the expected file.

AgentHerd can review only requests OMP sends. These checks do not cover every command,
local policy override, other versions or other operating systems. The restricted profile
does not expose native editing, subagents or AgentHerd's MCP tools.
