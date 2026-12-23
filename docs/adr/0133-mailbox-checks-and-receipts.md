# ADR 0133. Track mailbox checks, filing and channel receipts separately

- Status: Proposed
- Date: 2026-12-23
- Related: [#282](https://github.com/zszz3/AgentHerd/issues/282), [design PR](https://github.com/zszz3/AgentHerd/pull/283),
  [ADR 0099](0099-a-mailbox-for-the-herder.md), [ADR 0115](0115-outside-actions-are-recorded.md),
  [ADR 0127](0127-the-app-is-agentherds-own-channel.md), [ADR 0130](0130-each-device-has-its-own-herder.md).

## Context

A command returned an empty list while its page was offline. A low disk alert was filed
for immediate delivery just before a model connection failed. In both cases the desktop
showed success. A separate burst test returned 35 new items. The generic check saved 20
and marked all 35 seen. A second look could never recover the missing 15.

## Decision

Keep source health, pending work and transport results on the device running the source.
A command can establish its own exit status. A host reader can also check the target and
shape of the data. Report the strength of that evidence. Keep the last verified value
through a failed check. For the first check, preserve the existing silent baseline.

Owner permission to run a command is independent of permission to start work from a letter.
Use the same guard check and owner decision path for previews and recurring scripts.
A preview grants one read. Scope a recurring grant to the configuration on this device.
Pause an existing command with no matching grant. Keep a bounded history in local store
state. Recovery to a previous page match needs explicit permission and the same URL.

Schema 25 adds two local tables with primary keys. A transaction commits new letters and
their pending actions with source progress. An action records which letter is being filed
or which delivery owns it. A delivery can cover several letters. Store the delivery with
its outbox row, and settle both together. Keep the original destination. Reuse the outbox
key and retry schedule. The channel's acknowledgment establishes acceptance only.

Hand a mailbox reply back to core once with its claim. Never follow the ordinary chat send
path for a claimed reply. An explicit immediate notification can use a template without a
model. Recover a filed alert when its reply fails. Unfiled items can be claimed again.
Replaying a notification must never repeat the underlying task or timer.

## Consequences

Historical filing timestamps remain useful for history. They provide no delivery receipt.
Retain pending work past the normal history limit. After a crash, some sends have unknown
outcomes. Outside a known channel deduplication window the owner decides whether to resend.
No snapshot reader can reconstruct every intermediate change during downtime. A shell
still runs with the user's privileges. Static file checks cannot cover every dependency
or isolate a running program.

This leaves future goals free to use observed facts and gaps. A goal still needs evidence
of its own completion criteria. Nothing in this decision introduces a goal lifecycle.

## Verification

See [E2E-MAILBOX-RELIABILITY](../spec/07-delivery.md) for the restart, approval, page,
model and channel cases.
