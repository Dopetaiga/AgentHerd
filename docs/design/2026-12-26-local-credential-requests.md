# Local credential requests

**Proposed** on 2026-12-26 for [#315](https://github.com/zszz3/AgentHerd/issues/315),
following the [scope suggested in the issue](https://github.com/zszz3/AgentHerd/issues/315#issuecomment-8030718598).
See [ADR 0141](../adr/0141-the-host-uses-a-credential-for-one-operation.md).
Implementation needs separate approval in the issue.

## What the owner sees

> Ask Codex which stage failed in build 42.

Suppose the Host has a built-in CI connector for the project `paint`. The pet on the
computer running the task offers **Review locally**. Its private window shows the task,
agent, project, destination `https://ci.example.org`, operation **Read build status**,
build **42**, credential type and expiry. The owner enters a token in a masked field and
clicks **Approve this read and use the token once**. Codex gets
`{"status":"failed","stage":"test"}`. The owner can also click **Deny** or close the
window without submitting. The Host saves no credential. Build 43 needs a new request.

## Request protocol

1. **Task → Host.** During a live ACP turn the task calls
   `tool_call("CI_BUILD_STATUS", {"build":42})` through the
   [task gateway](../spec/09-agent-tools.md). This example catalog entry takes only a
   positive integer. The connector fixes the HTTPS origin, project, method, path template
   and authentication scheme. Reject extra fields, batches, direct calls and plugins. The Herder
   can delegate the read to a task but cannot request or approve credential use.
2. **Host → pet.** Keep the call open. The Host binds a fresh private ID to the authenticated
   task, session, turn and call, the owner, channel binding, task home, connector revision,
   destination, operation and exact arguments. Keep this in memory. The inbox timeout runs
   from creation, including time in the queue. Opening the window or sending a reminder
   never resets it. Render the full operation from the data used for dispatch. If any
   detail would be cut or redacted, refuse the call.
3. **Owner → Host.** Only the current private window may submit the password or token.
   Electron main checks its visible top-level document and sends the decision over a private
   port to the Host utility process it started. The Host checks the request ID, window
   generation and one-time nonce. No private port means no dispatch. The agent receives
   no private ID or credential handle.
4. **Host → service → task.** Immediately before sending, recheck the binding, permissions,
   live turn, call, document and deadline. Atomically claim the pending request once and
   hand it to the connector with no intervening wait. Only the Host sends the credential.
   Return only validated status and stage codes from fixed lists, or a fixed error code.

## Who can decide

Run the guard list first. A hit can only escalate. Apply the
[approval pipeline](../spec/04-herder.md#3-approval-pipeline) to the underlying operation.
For this route an explicit deny always blocks, even when a guard asks. Errors and unclear
decisions escalate to the owner. No failure grants permission.

| Permission for the operation | What the owner must do |
| --- | --- |
| Already allowed, including by a [connection action choice](../adr/0114-the-owner-sets-each-connection-action.md) | Confirm credential use once in the private window, in every mode. |
| The pet may approve it | One private confirmation can approve the operation and consent to credential use together. |
| Only the bound channel may approve it | Require that approval before opening the window. Keep [exact approvals](../spec/05-channels.md#approval-sources) and their previews on the original bound card. |

The pet and bound Feishu chat share eligible ordinary items under the
[binding rules](../adr/0127-the-app-is-agentherds-own-channel.md). The first valid owner
answer closes all copies of that item. Deny or skip ends the whole request. If an ordinary
allow wins, discard any stale combined submission and ask locally for credential use alone.

No rule, Reviewer, task grant, chat reply, shortcut or bulk answer can give that consent.
Never ask for a password in chat. A [relay](../adr/0019-relay-verbatim-board-and-reports.md)
can pass text through verbatim.

## Cancellation and results

Before dispatch, refusal, cancellation or expiry means `not-sent`. Cancel if the window
closes or reloads, the binding or policy changes, the gateway or private port is lost, or
the task or turn ends. Match cancellation to the socket and typed call ID. Close the item
and window together. Ignore replays. Clear the field on submission or close. Drop values
on every exit.

An explicit service rejection is `rejected`. A lost reply after dispatch means `unsure`,
even on cancellation. Tell the owner to check the service. Never follow redirects, retry
automatically or restore a pending request.

[ADR 0115](../adr/0115-outside-actions-are-recorded.md) excludes read-only app calls.
This proposal adds a local attempt record for the read with only task ID, action, decision
source, time and state. Mark it before sending and settle it afterwards. On restart report an
unsettled record as `unsure`. Recording grants no permission and never blocks the call.
Without a record, the Host cannot reconstruct the outcome.

## Threat model

- **Untrusted callers.** Use a sandboxed, isolated window with a narrow preload, no Node
  access, remote content or navigation. A CLI Host, generic local API, ordinary renderer
  or paired device cannot submit. No secret passes through MCP, a plugin, a shell, a file,
  process arguments, the environment or standard input. Keep no session cookie for later use.
- **Service echoes and errors.** Trust the named service to receive the credential. Treat
  its output as untrusted. Discard raw bodies, headers and exceptions inside the connector.
  Check for the submitted value while the call is live. Apply the
  [redaction helper](../spec/06-security.md#2-secrets) before display, logging or storage.
  Keep secrets and private window data out of prompts, transcripts, cards, notifications,
  reports, memory, logs, `herd.db`, its change log and snapshots.
- **Other devices.** Keep private requests and decisions off the
  [device link](../spec/02-architecture.md#8-several-devices), including its queues.
  Future shared tasks may carry a safe report. Only the task's home can use the credential.
  The private window cannot protect a compromised desktop or prove a human clicked.

## Proposed E2E scenarios

Use `mock-agent`, `channel-fake`, an owned desktop window and a fake service that counts
calls. Generate a harmless marker in memory. These are acceptance criteria for later work.

| Exercise | Expected observation |
| --- | --- |
| Approve build 42 twice concurrently, then replay the answer for 43 or a new turn | One call for 42, only the two result codes returned. No other call. |
| Race a Feishu refusal against local confirmation in both orders | Refusal first gives zero calls. Local confirmation first gives one. Both copies close. |
| Combine a guard hit with a deny rule. Then remove the deny and set the action to run without asking | The deny blocks. The guard still escalates in the second case. |
| Try the wrong owner, a paired device, the local API and a retired window. Try a channel-only approval from the pet | Zero calls. A valid bound-channel approval still waits for private input. |
| Allow the read without private consent, skip, expire in the queue, change the destination, close the window or cancel during review | Zero calls, even after a late confirmation or restart. |
| Reject the token, redirect, or drop the connection after receipt | One attempt each. No second destination or retry. An unsettled attempt is unsure on restart. |
| Echo the marker in split responses and errors. Inspect agent output, prompts, first and retried deliveries, logs, database, snapshots and device queues | No marker or raw service text in any of them. |
