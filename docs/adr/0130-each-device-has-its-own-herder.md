# ADR 0130: Each device has its own Herder; devices share tasks and memory

- Status: Proposed
- Date: 2026-12-22
- Related: [A Herder on every device](../design/2026-12-18-one-herder-many-devices-design.md) (D1, D3,
  D9–D11, D13–D17), [0018](0018-one-herder-as-secretary-separate-approvals.md),
  [0053](0053-the-herder-tells-task-results.md), [0057](0057-decisions-the-owner-made.md),
  [0064](0064-permission-follows-the-work-and-intake-starts-on-trial.md),
  [0129](0129-herd-db-changes-are-kept-in-an-append-only-log.md)

## Context

The design of 2026-12-18 had one Herder for all devices. Its conversation, folds, memory and tasks
were to be copied to every device, and any device could run its next turn. That needs:

- a turn lock from the server, and a rule for a lock that is lost;
- a full copy of herd.db on every device, the phone included, kept equal by replaying changesets
  (ADR 0129);
- one log that several devices write at the same time: the one running the turn, the ones running
  tasks, the one on background duty.

In a real run the change log grew 3.3 MB in 30 minutes, and 87 % of it was the Herder's own context.
Most of what would travel is the part no other device needs.

On 2026-12-22 the maintainer chose another shape: 「每个设备各自一个主管。。。但是任务状态是共享的」
and 「记忆是共享的」.

## Decision

1. **Each device has its own Herder**, with its own conversation. A message goes only to the Herder
   of the device where the owner said it.
2. **A task has one home**, the computer that runs it. Only the home changes the task. Other devices
   keep a copy to read and send commands: start, prompt, stop, end, answer an approval. Each command
   has an id and runs once. The copy carries the owner's words, the device they came from and the
   latest report, so another Herder can tell which task the owner means.
3. **Memory is shared.** Each entry names the device it came from. A decision that allows a step
   leaving the computer counts only on the device where the owner said it, until the owner confirms
   it on another one. One computer tidies the shared memory.
4. **A project has an id of its own.** Memory and tasks name the id, and each device keeps which of
   its folders that is. The same git remote or the same first commit joins two folders. The same name
   alone never does: the owner is asked once.
5. **Every device shows a task's result; one tells it.** The device of the owner's last input rings,
   and only its Herder says the result in its own words.
6. **Feishu, mailbox sources and timers belong to the computer where they were set up.**

The design document has the details of each.

## Alternatives

- **One Herder shared by all devices** (the design of 2026-12-18). The owner could go on with the same
  conversation anywhere. It costs the lock, the full copies and the replay above, and a mistake in
  any of them stops the Herder on every device.
- **Separate Herders that share nothing.** Simplest, but the owner would teach each device the same
  things, and could not see or steer a task from another device.
- **Sharing the conversation too.** Two Herders writing one conversation is the shared Herder again.
- **A project known by its git address.** Some projects have none, and an address can change.
- **A project known by its folder**, as memory does today. The same project has another path on
  another computer.
- **The Herder that gave the work tells the result.** That device may be off, for example a locked
  phone.

## Consequences

- No turn lock, no duty lease and no copy of herd.db between devices.
- What the owner said on one device is unknown to the Herder on another, except through tasks and
  memory.
- Nothing reads the change log of ADR 0129 now. Whether to turn it off is open (Q6 in the design).
- Plan 022 draws its line in the wrong place: its Herder part keeps the tasks, the inbox and the
  store, and a workstation only runs agents. Now each computer has both. What crosses between devices
  is close to the task methods of `HerderHost` (`packages/core/src/herder-port.ts`). Plan 022 is on
  hold and has to be rewritten or dropped.
- Memory scopes change from `project:<folder>` to a project id.
- The sync server still needs its own ADR and a baseline change before it is built: frozen default 1
  says AgentHerd has no server of its own.
