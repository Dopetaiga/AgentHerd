# ADR 0127: The desktop pet works without Feishu

- Status: Accepted (by the maintainer, 2026-12-21)
- Date: 2026-12-20
- Related: [Design D8 and D9](../design/2026-12-18-one-herder-many-devices-design.md),
  [Desktop approvals and app accounts](../design/2026-12-20-desktop-approvals-and-app-accounts.md),
  [Plan 021](../../plans/021-the-herd-runs-without-feishu.md),
  [0005](0005-channel-abstraction-feishu-first.md), [0012](0012-channel-is-the-only-decision-surface.md),
  [0070](0070-a-desktop-pet.md), [0124](0124-mijia-writes-require-exact-owner-confirmation.md)

## Context

The desktop pet currently depends on a bound Feishu bot. Binding calls `restartHerd()`, which
ends active agent sessions. Once the pet can start work on its own, the owner may already have
tasks in progress and a private conversation when they decide to connect the bot.

## Decision

The app channel works on its own. The pet is the only local chat entry in this phase. The owner
can skip the bot step during first run and reopen a closed pet from desktop settings.

Attach the verified bot to the running Herd. Keep the same agent sessions, task queues and open
requests through setup, cancellation and failure. Start sharing new messages and eligible cards
only after binding succeeds. Keep earlier messages and their updates local. A new report from an
existing task can go to both entries.

Keep one owner and check the source of each answer. The pet stays local. Binding cannot turn an
old local card into a Feishu approval. Existing channel-only and exact approval rules still apply.

Show bot setup in Settings and Feishu tool access under App connections. The bot carries messages
and cards. Reading documents or changing calendars requires the appropriate tool authorization.

## Alternatives

- Restart the Herd after scanning. This interrupts work and makes the owner resume tasks.
- Replay the conversation to populate the new chat. This sends material the owner shared before
  connecting Feishu and risks presenting stale decisions.

## Consequences

This revises the Feishu requirement in ADR 0005 and extends the channel and pet roles in ADRs
0012 and 0070. Delivery must respect the original destination of queued messages and card updates.
The app must distinguish a running Herd, a connected bot and a signed-in tool account. Existing
`lark-cli` setup may still need the bot's app credentials when no app is configured.
Trusted desktop confirmation and independent tool account setup are follow-up proposals.
This decision grants no additional approval authority or provider permissions.
It changes frozen default 4 (who may answer) and 8 (where escalated items go): baseline 0.3.0.
