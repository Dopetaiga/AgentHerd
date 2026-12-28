# Plan 028: An allowed device answers the approvals of a computer's tasks

## Status

- Milestone: M3
- Size: S
- Risk: HIGH (an answer from a device can let a command run on this computer)
- Depends on: 027
- Planned at: `2e4d0a7`, 2026-12-28

## Why this matters

A task given from the phone stops at its first approval until the owner is back at the computer
([issue #320](https://github.com/zszz3/AgentHerd/issues/320)). This is the approvals half of step 4 of
that issue ([design](../docs/design/2026-12-24-tasks-from-the-phone.md) §6).

## Current state

A device sees the approvals that wait, with a hash of their text. It cannot answer them.

## Scope

**In scope:** `task.command` with `approve`, and what the switch of a device says it allows.

**Out of scope:** which device rings (the other half of step 4), approvals that need the chat channel
(issue #321), the phone app.

## Steps

1. `packages/core`: `Inbox.answerWaiting` and the command `approve`. Schema 30 turns the switches off.
   **Verify:** E2E-TASKS-APPROVE passes.
2. The desktop app says that the switch covers approvals. **Verify:** `pnpm check` passes.

## Done criteria

- [x] All steps verified
- [x] Specs 02 and 06, the glossary and the E2E table updated
- [x] `plans/README.md` state updated

## STOP conditions

- An approval that needs the chat channel could be allowed from a device.
- An answer could count for a text the owner did not see.

## Maintenance notes

- Pull request #309 also adds a schema. The one merged later takes the next number.
- A computer without this plan refuses `approve` as `bad-command`; the phone then says to update.
