# Plan 022: The host has a Herder part and a workstation part, with one plain-data interface between them

> **On hold since 2026-12-22. Do not execute.** [ADR 0130](../docs/adr/0130-each-device-has-its-own-herder.md)
> gives every computer its own Herder, tasks, inbox and store. Devices now meet at task commands and
> task updates, not between a Herder part and a workstation part. Rewrite this plan or drop it.

> **Executor instructions:** Follow this plan step by step. Run every **Verify** command and
> compare with the expected result. If a STOP condition happens, stop and report. Do not
> improvise. When done, set the state of this plan in `plans/README.md`.

> **Drift check (run first):** `git diff --stat fa5b784..HEAD -- packages/core/src packages/acp-client/src packages/host/src/host.ts packages/host/src/mcp-socket.ts packages/host/src/run.ts packages/herder/src/tools.ts`.
> If files changed in a way that makes "Current state" wrong, STOP.

## Status

- Milestone: M3 (one Herder on every device; master document
  [2026-12-18-one-herder-many-devices-design.md](../docs/design/2026-12-18-one-herder-many-devices-design.md),
  decisions D2, D4, D10, D13)
- Size: L
- Risk: HIGH (every task's life goes through the new interface; behavior must not change)
- Depends on: nothing (independent of plans 020 and 021)
- Planned at: `fa5b784` (main), 2026-12-18

## Why this matters

Later, tasks run on several computers while one Herder directs them (P1-c in the master document).
That needs a line between what the Herder decides and what a computer does: start agents, keep task
copies, run git, relay MCP. Today that work is woven into `core`. This plan draws the line inside one
process and changes nothing the owner sees. A later plan carries the same interface over the sync
server. The test that proves the line is real: every call and event can pass through JSON and the
existing E2E tests still pass.

## Current state

Facts from a code map on `5ddc2fb`, rechecked line by line against `fa5b784` (main).

**How a task starts.**

1. The Herder tool `session_start` (`packages/herder/src/tools.ts:637`) resolves the project
   (`resolveProject` `:233`, `isDirectory` with `statSync` `:242-248`, used at `:749`, `:760`) and
   calls `host.startTask(...)` (`:827-839`).
2. `HerderHost.startTask` (`packages/core/src/herder-port.ts:151`), built in `Herd.herderHost()`
   (`packages/core/src/herd.ts:344-358`), calls `Herd.startTask(…, "herder")` (`herd.ts:616-626`),
   then `TaskRunner.startTask` (`packages/core/src/task-runner.ts:100`) and `startFresh` (`:133`).
3. `startFresh`: picks the model and profile (`:148-157`); `workspaceFor` → `ctx.workspaces.create`
   (`:305-308`; the worktree at `packages/core/src/workspace.ts:266`); `ctx.registry.add`
   (`task-runner.ts:208`); `startAgent(profile, {cwd})` (`task-runner.ts:218`; spawn at
   `packages/acp-client/src/connection.ts:338`); `connection.newSession(cwd, mcpServers(...))`
   (`task-runner.ts:227`; `mcpServers` registers a per-task token through `ctx.mcp.register`,
   `task-runner.ts:58-72`); `listen` (`task-runner.ts:259`); first prompt → `runTurn`
   (`task-runner.ts:1403`).

**Machine-local work during a task, all owned by `TaskRunner`, none behind a port:**

- prompt `connection.prompt` (`task-runner.ts:1465`), steer (`:513`), cancel (`:821-842`), reopen
  with `loadSession` / `newSession` (`:701-793`), model switch restarts the agent (`:1201-1250`). The
  only interface is `AgentConnection` (`connection.ts:134-196`), kept on `Following.connection`
  (`packages/core/src/herd-context.ts:267`).
- permission: `connection.on("permission")` → `onPermission` (`task-runner.ts:997-1004`,
  `packages/core/src/permission.ts:28`), which calls `decide()` (`packages/core/src/pipeline.ts:340`)
  with Store rules, `ctx.mode()`, the guard list (`opts.extraGuards`) and turn permits
  (`permission.ts:62-71`), answers with `request.respond` (`:108`, synchronous boolean) or adds an
  inbox item (`:180`).
- events: `listen` (`task-runner.ts:1006-1049`) writes tool status, outside actions (ADR 0115),
  transcript, feeds the watchdog and the registry; agent exit revokes the MCP token and marks unsure
  actions (`:1050-1068`).
- task copy: `syncIn` → `workspaces.beforeTurn` (`:321-334`, called at `:1418`); `syncOut` →
  `afterTurn` (`:340-357`, at `:1480`); `takeTaskVersion` (`:378`); `existsSync(ws.root)` in Herder
  logic (`:323`, `:343`, `:409`).
- publish (ADR 0111): inside the inbox answer callback (`permission.ts:186-259`) →
  `ctx.workspaces.publish` (`:200`, `workspace.ts:378`) with a `beforePush` closure that reads
  `store.listRules()` and `ctx.mode()` (`permission.ts:204-211`).
- stop: `Herd.endTask/stopTask` (`herd.ts:658-670`) → `endTask` / `finishEnd`
  (`task-runner.ts:857-908`).
- watchdog: built by `Herd` (`herd.ts:139-145`), fed by `TaskRunner` (`task-runner.ts:424`, `:1455`,
  `:1474`, `:1034`, `:1065`, `:867`); it imports only clock and texts.

**MCP gateway.** The local relay: `mcpServerFor` (`packages/host/src/mcp-socket.ts:32-39`),
`serveMcp` (`:111-132`, started in `packages/host/src/run.ts:48`), token map `register` / `revoke`
(`packages/core/src/mcp-gateway.ts:309-318`), and a readiness check that reads
`connection.sessionMode` (`task-runner.ts:62-70`). The Herder side: `handle` (`mcp-gateway.ts:337`),
the tool catalog (`:369-379`), `herd_ack` / `herd_report` (`:382-401`), app-call approval
(`:596`, `:637-652`).

**Tangles.** `HerdContext` (`herd-context.ts:329-358`) holds store, registry, watchdog, workspaces,
mcp and `following` together; `Following` (`:202-268`) mixes Herder task state with `connection`,
`agentSessionId` and `workspace`; event handlers write Store and Registry synchronously; profiles
carry machine-local commands and env (`herd.ts:261`; `packages/host/src/host.ts:1320-1332`).

**Tests.** No shared helper. Each E2E file builds its own Herd, for example
`packages/core/test/e2e/approval.e2e.test.ts:20-78` (mock agent `BIN`, `profile(script)`,
`FakeChannel("owner")`, `Store.open(":memory:")`, `new Herd({...})`, `herd.start()`,
`herd.run(...)`). `new Herd(` appears in 31 test files (25 in `packages/core/test/e2e`).

**Sizes (lines).** `task-runner.ts` 1617, `workspace.ts` 919, `herd.ts` 774, `mcp-gateway.ts` 669,
`herd-context.ts` 452, `permission.ts` 289, `connection.ts` 655, `host.ts` 2489, `tools.ts` 1210.

## Design (decided; do not change without the maintainer)

**Herder part** (stays in `core`): Herd, Herder port, Registry, Store, Inbox, outbox, board,
watchdog, `decide` (pipeline, rules, mode), the MCP gateway's `handle` and tool catalog, task reports,
outside-action records.

**Workstation part** (new, `packages/core/src/workstation/`): agent processes through `acp-client`,
task copies (`Workspaces`, git), the MCP relay's token map and readiness, project lookup on disk.

**Interface rules.**

1. Every operation's arguments and results, and every event, are plain data that survive
   `JSON.parse(JSON.stringify(x))`. No callbacks, class instances, sockets or `Buffer`s cross it
   (images as base64 strings).
2. Every operation names a workstation id and a task id. In this plan there is one workstation,
   `"local"`.
3. Operations are async. The Herder part never reads the workstation's state directly (no
   `existsSync` on a task copy, no `connection` field).
4. The Herder part keeps deciding: permission requests arrive as events and are answered by an
   operation. Where the guard list also runs on the workstation is decided in phase 1 (it may only
   escalate, so running it twice is safe).

**Starting list (a proposal from the code map; adjust only within the rules above):**

- Operations, Herder → workstation:
  `prepareWorkspace(taskId, project, {inplace, previous})` → workspace info;
  `openSession(taskId, launch, cwd, mcp, model?, mode?)` → {agentSessionId, agentVersion,
  acceptsImages, steers, loadsSessions};
  `loadSession(taskId, agentSessionId, cwd, mcp)`;
  `prompt(taskId, text, images)` → {stopReason};
  `steer(taskId, text, images)` → boolean;
  `cancel(taskId)`;
  `syncBeforeTurn(taskId)` / `syncAfterTurn(taskId)` → {applied, conflicts, exists};
  `takeTaskVersion(taskId)` → files;
  `publish(taskId, target, policy)` → result;
  `answerPermission(taskId, requestId, outcome)` → boolean;
  `closeSession(taskId)`; `removeWorkspace(taskId)`;
  `findProjects(name)`; `isDirectory(path)`.
- Events, workstation → Herder:
  `sessionUpdate(taskId, update)` (messages, tool calls and their updates, mode);
  `permissionRequested(taskId, requestId, toolCall)`;
  `agentExited(taskId, code, signal)`;
  `mcpMessage(token, msg)` → reply.
- `launch` is the profile data the host builds today (command and env with local paths). That is a
  known leak: in phase 1 the workstation builds its own launch from `{agent, model}`. Keep it as data
  now.

## Scope

**In scope:**

- The interface type, `LocalWorkstation` (moving today's code behind it), the Herder part calling only
  the interface.
- `Following` split: Herder task state keeps a workstation id; the session handle and workspace live
  in the workstation.
- `answerPermission` async; publish without a cross-boundary callback.
- The MCP relay's token map and readiness moved to the workstation; `handle` stays.
- Project lookup for the Herder's tools through the interface.
- A JSON round-trip wrapper for tests, and an import-boundary test.
- ADR 0128 (Proposed); spec 02 §2-3.

**Out of scope:**

- Any network transport, a second workstation, choosing a computer (D13).
- Host-level machine services the Herder uses directly: docs folder, lark-cli, Chrome/CDP for 小红书
  and 知乎, plugins, mailbox script sources, `gh`, agent downloads and logins, files dropped on the
  pet (see Maintenance notes).
- Where launch data is built; the guard list on the workstation.
- Any change the owner can see.

## Commands you will need

```bash
pnpm install
pnpm check
pnpm vitest run packages/core/test
pnpm vitest run packages/herder/test packages/host/test
pnpm test
```

Run `pnpm vitest run packages/core/test` after every step. Each step must leave it green.

## Steps

### Step 1: ADR 0128 (Proposed) and the interface type

- Write `docs/adr/0128-the-host-has-a-herder-part-and-a-workstation-part.md` (ADR 0001 format,
  status `Proposed`), add it to `docs/adr/README.md`. Decision: the Design section above. Link the
  master document.
- Add `packages/core/src/workstation/types.ts` with the operations and events as TypeScript types and
  a short comment per member. No implementation yet.

**Verify:** `pnpm check` → passes; `grep -c "0128" docs/adr/README.md` → `1`.

### Step 2: A JSON round-trip wrapper and a fake workstation (test helpers)

- `packages/core/test/helpers/json-workstation.ts`: wraps any workstation; every argument, result
  and event goes through `JSON.parse(JSON.stringify(x))`; a value that changes in the round trip
  (for example `undefined` inside arrays, a `Buffer`, a function) fails the test.
- `packages/core/test/helpers/fake-workstation.ts`: answers operations from a script, no processes.

**Verify:** unit tests for both helpers pass.

### Step 3: Sessions behind the interface

- Add `packages/core/src/workstation/local.ts`: `LocalWorkstation` keeps a map from task id to the
  `AgentConnection`, does `startAgent`, `newSession`, `loadSession`, `prompt`, `steer`, `cancel`,
  `close`, and forwards connection events as the interface's events.
- `TaskRunner` calls the workstation instead of `startAgent` and `connection.*`. `Following` drops
  `connection`; it keeps `workstation: "local"`. Model switch (`task-runner.ts:1201-1250`) becomes
  close + open through the interface.
- Event handlers in `listen` (`:1006-1068`) receive the interface's events; what they write to Store,
  Registry and the watchdog does not change.

**Verify:** `pnpm vitest run packages/core/test` → all pass, unchanged.

### Step 4: Task copies behind the interface

- `prepareWorkspace`, `syncBeforeTurn`, `syncAfterTurn`, `takeTaskVersion`, `removeWorkspace` in
  `LocalWorkstation`, using `Workspaces` as today.
- Remove `existsSync(ws.root)` from Herder logic (`task-runner.ts:323`, `:343`, `:409`): the answer
  comes in the sync result (`exists`).

**Verify:** `pnpm vitest run packages/core/test` → all pass.

### Step 5: Permissions and publish

- `permissionRequested` event → `onPermission` as today → `answerPermission` (async). Find every
  caller that uses the synchronous boolean of `request.respond` (`permission.ts:108`, `:176`) and
  keep its behavior with the awaited result.
- Publish: read `permission.ts:186-259` and `workspace.ts:378`. Replace the `beforePush` closure with
  plain data computed by the Herder part (the rules and mode it reads), or with a two-step call
  (prepare → Herder checks → push). Pick the one that keeps every existing publish test passing.

**Verify:** `pnpm vitest run packages/core/test` → all pass; the publish and approval E2E tests are
unchanged.

### Step 6: MCP relay

- The token map (`mcp-gateway.ts:309-318`) and the readiness check (`task-runner.ts:62-70`) move to
  the workstation. The relay socket (`packages/host/src/mcp-socket.ts`) delivers
  `mcpMessage(token, msg)`; the Herder part's `handle` is unchanged.

**Verify:** `pnpm vitest run packages/core/test packages/host/test` → all pass, including
`packages/host/test/pi-mcp.e2e.test.ts` and `packages/core/test/e2e/mcp.e2e.test.ts`.

### Step 7: Project lookup

- `findProjects` (`tools.ts:972` → `project-find.ts:53-70`), `resolveProject` and `isDirectory`
  (`tools.ts:233-248`) go through the Herder host to the workstation. The Herder's tool results do
  not change.

**Verify:** `pnpm vitest run packages/herder/test` → all pass.

### Step 8: Prove the line

- Run the core E2E suites with `LocalWorkstation` wrapped in the JSON round-trip wrapper (a test
  switch, for example an environment variable read only by the test setup). Every suite must pass.
- Add one E2E test that runs a task against `fake-workstation` (no agent process) and checks the
  Herder side sees the same events and decisions.
- Add an import-boundary test: Herder-part files (list them in the test) import nothing from
  `@agentherd/acp-client`, `node:child_process`, or `./workstation/local.ts`.

**Verify:** `pnpm test` → all pass, with and without the wrapper.

### Step 9: Docs

- Spec 02 §2 (processes) and §3 (packages, dependency rules): the two parts and the interface.
- Master document: a progress line.

**Verify:** `pnpm check` → passes.

## Test plan

- New: JSON round-trip wrapper and fake workstation (Step 2), the fake-workstation E2E and the
  import-boundary test (Step 8).
- Existing: every test in `packages/core/test`, `packages/herder/test`, `packages/host/test`
  unchanged, and the core E2E suites again through the JSON wrapper.
- No new row in `docs/spec/07-delivery.md`: nothing the owner sees changes.

## Done criteria

- [ ] The Herder part reaches agents, task copies, the MCP token map and project lookup only through
      the workstation interface.
- [ ] All tests pass, and the core E2E suites pass through the JSON round trip.
- [ ] The import-boundary test passes.
- [ ] ADR 0128 in the index; spec 02 §2-3 updated; a progress line in the master document.
- [ ] `plans/README.md` state updated.

## STOP conditions

- An existing test has to change its expected result (behavior changed).
- An operation cannot be made plain data without changing behavior (for example publish needs a live
  callback and no two-step form keeps the tests passing).
- A synchronous answer is needed across the interface and making it async changes an outcome.
- `packages/protocol` would need a change.
- A check fails twice after a fix attempt.

## Maintenance notes

- Machine services the Herder uses directly stay in the host for now. In phase 1 each belongs to a
  computer and must be routed like the workstation operations: docs folder (`packages/host/src/docs.ts`),
  lark-cli (`lark.ts:108`), Chrome/CDP (`cdp.ts:260-274`, `xiaohongshu.ts:229`), plugins
  (`host.ts:416`, `:1249-1253`), mailbox script sources (`mailbox-sources.ts:361`), `gh`
  (`host.ts:1225`), agent downloads and logins (`host.ts:370`, `:1484`), launch env
  (`host.ts:1320-1332`), files dropped on the pet (`host.ts:1650`, `pet-drop.ts:61`).
- `launch` crosses the interface with local paths. P1-c moves building it to the workstation.
- With plan 020 in place, rows written by event handlers (transcript, tool status, outside actions)
  are the rows a remote workstation will own in phase 1 (master document, "Who writes which rows").
