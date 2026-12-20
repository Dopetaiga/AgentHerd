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
Use shell commands for changes. Add `--only-mcp agentherd` and pass the bundled
`omp-mcp.yml` overlay with `--config`. The overlay limits the local approval exceptions to
the named AgentHerd gateway tools. The gateway checks the task token and applies its usual
approval rules to each underlying action. The owner’s OMP files stay unchanged. The ACP session mode named
`default` does not confirm the approval policy, so the launch argument sets that policy.

## Evidence and limits

On Windows with OMP 19.4.8 and a local mock model, the native write tool returned a denial
without sending an ACP request. With the restricted tool list the model saw only the four
listed local tools alongside the MCP tools. Reading a workspace file ran without a request. A shell redirect sent
`session/request_permission` with the command in `rawInput.command`. Selecting `reject_once`
left the target absent. Selecting `allow_once` on a separate request created its target.
The host's connection check opened a session without a prompt.
With the real CLI, a local mock model and the fake channel in observe mode, the task runner
showed the command on the approval card. Denying it prevented the write and allowing a
separate command created the expected file.

OMP 19.4.8 loaded the ACP-supplied MCP server even with `--no-tools`, but locally denied
`herd_report` under `always-ask` without the overlay. The default 250 ms startup window
sometimes expired before the relay was ready. With `OMP_MCP_STARTUP_TIMEOUT_MS=5000`,
the first turn could report progress and search the catalog. A simulated mail action via
`tool_call` ran zero times after denial and once after approval. No real mail was sent.

AgentHerd can review only requests OMP sends. These checks do not cover every command,
local policy override, other versions or other operating systems. The restricted profile
does not expose native editing or subagents.
