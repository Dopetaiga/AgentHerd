# Plan 021: The Herd runs without Feishu: the pet is AgentHerd's own channel, and Feishu is one more entry when bound

> **Executor instructions:** Follow this plan step by step. Run every **Verify** command and
> compare with the expected result. If a STOP condition happens, stop and report. Do not
> improvise. When done, set the state of this plan in `plans/README.md`.

> **Drift check (run first):** `git diff --stat fa5b784..HEAD -- packages/host/src/pet.ts packages/host/src/host.ts packages/core/src/inbox.ts packages/core/src/owner-commands.ts packages/core/src/herd.ts apps/desktop/src/renderer/src/firstrun apps/desktop/src/renderer/src/store.ts apps/desktop/src/renderer/src/pet/pet-state.ts`.
> If files changed in a way that makes "Current state" wrong, STOP.

## Status

- Milestone: M3 (one Herder on every device; master document
  [2026-12-18-one-herder-many-devices-design.md](../docs/design/2026-12-18-one-herder-many-devices-design.md),
  decisions D8 and D9)
- Size: L
- Risk: MEDIUM (owner checks and approval sources in the inbox; first run)
- Depends on: nothing (independent of plans 020 and 022)
- Planned at: `fa5b784` (main), 2026-12-18
- Revised at: `c50d627`, 2026-12-20. See [ADR 0127](../docs/adr/0127-the-app-is-agentherds-own-channel.md) (Proposed).
- [Issue #260](https://github.com/zszz3/AgentHerd/issues/260) covers stage 1 of
  [Desktop approvals and app accounts](../docs/design/2026-12-20-desktop-approvals-and-app-accounts.md).

## Why this matters

Today AgentHerd does nothing until the owner binds Feishu: the Herd does not start and the pet refuses
every message. The owner wants AgentHerd's own app to be the way in, with Feishu optional. After this
plan the owner installs AgentHerd, picks a Herder model and talks to the Herder in the pet; a Feishu
binding adds an entry for new messages without interrupting tasks. Later plans add the phone app
and other computers as views of this same app channel. Spec: 05-channels, 02-architecture §1.

## Current state

**The Herd needs Feishu.**

- `packages/host/src/host.ts:1210`: `restartHerd` returns when `config.channel === undefined`.
- `host.ts:1219-1220`: the Herd gets `channel: this.petFeed.wrap(this.opts.createChannel(locale))` and
  `binding: config.channel`.
- `host.ts:2155-2193`: `setupFeishu` runs `channel.setup(ui)`, writes `config.channel` (`:2183`) and
  calls `restartHerd` (`:2186`).
  This calls `stopHerd` first. `Herd.stop` ends active tasks and records interrupted work for the
  next start (`packages/core/src/herd.ts:745-765`). Resuming a task would start another session.
- `host.ts:1569-1574`: `status().channel = {bound, appId, connected, error}`; `connected` and
  `channelError` are set at `:1193`, `:1350-1351`, `:1356`. `host.ts:1625`: `PetView.connected`.
- `host.ts:407-413` supplies the bot's app credentials when `lark-cli` has no app configured.
  The separate tool sign-in starts in `packages/host/src/lark.ts:337-351`.

**The pet is a tee in front of the Feishu channel** (ADR 0070, `packages/host/src/pet.ts`):

- `PetFeed` (`:351`) keeps `lastLine`, the open cards (`open`, a map from ref to view), `sink`,
  `ownerId`, `inner` and the echo state (`:352-361`). A card is open while its view has buttons
  (`sent()` `:519-536`, `updated()` `:548-568`).
- `PetChannel` (`:571-642`) implements `Channel` by delegating everything to `inner`: `id` and
  `capabilities` are the inner channel's, refs come from `inner.send` (`:614`), `start` starts the
  inner channel and then `feed.attach(binding, inbound => sink(inbound, "local"))` (`:594-601`).
- `say` (`:407-427`) and `press` (`:484-493`) deliver `{kind, ..., from: ownerId}` through `sink`;
  `inbound()` (`:495-500`) throws 「AgentHerd 还没连上飞书，先在 App 里设置好」 when `attach` has not run.
- The echo of what the owner typed in the pet is quoted into Feishu (`:429-462`, `:609-637`); it is
  already skipped when `inner` is undefined (`:415`, `:491`).

**Core reads one field of the binding: `ownerId`.**

- `packages/core/src/owner-commands.ts:67` and `packages/core/src/inbox.ts:369`: inbound from anyone
  else is dropped. `inbox.ts:573`: decisions record `ownerId` (column `owner_id`).
- `packages/core/src/herd.ts:459-462`: `channel.start(binding, (inbound, source = "channel") => ...)`.
  The source is `"channel"` or `"local"` (`inbox.ts:35`).
- Capabilities are never checked; `update` and `pin` are called unconditionally (board
  `core/src/board.ts:96-104`, inbox refresh `inbox.ts:644-646`).
- Herder alerts parse refs as `"channelId:id"` (`herd.ts:494`).

**Some approvals cannot come from the pet.**

- `inbox.ts:239`: an item added with `approval !== false` gets `channelApproval`.
- `inbox.ts:564-569`: `allow` for such an item is dropped unless `source === "channel"`, with audit
  `inbound.dropped` / `channel-approval-required`.
- WeCom and DingTalk calls that reach the inbox require channel approval
  (`packages/core/src/app-calls.ts:244-264`). The owner's existing action choices still apply
  before a card is raised ([ADR 0114](../docs/adr/0114-the-owner-sets-each-connection-action.md)).
  Feishu document commands follow the ordinary command approval path.
- The general local API accepts `petPress` calls. Knowing the owner's ID alone does not prove
  that the owner clicked a button.

**Exact approvals stay in the bound chat** (ADR 0124, added on main after the first draft of this
plan):

- An item view may carry `exactApproval` (literal text, `packages/protocol/src/index.ts:225`); a
  channel declares `exactApproval?: true` when it can send that text as is and bind an answer to the
  card (`index.ts:388`); an action may carry `cardRef` (`index.ts:334`).
- The inbox closes an exact approval as `closed` at once when `channel.exactApproval !== true`
  (`packages/core/src/inbox.ts:262`), and accepts an answer only from source `"channel"` whose
  `cardRef` is that card (`inbox.ts:383-392`).
- The pet never shows one: `isExactApproval` (`packages/host/src/pet.ts:92`); `PetChannel` copies the
  inner flag (`pet.ts:583`) and sends and updates exact views straight to the inner channel
  (`pet.ts:611`, `pet.ts:633`).

**Duplicate owner messages are dropped by receipt**, for source `"channel"` with a message ref only
(`packages/core/src/owner-commands.ts:73-81`, `claimOwnerMessage` in `packages/core/src/store.ts:543`).
The pet's source is `"local"`, so the pet is not affected.

**The desktop app requires Feishu in its first run and its status lines.**

- `apps/desktop/src/renderer/src/store.ts:225-228`: `needsOnboarding = !status.channel.bound || no
  Herder model`.
- `firstrun/FirstRun.tsx:2,30,43,45` (steps include `"feishu"`), `:183-188` (「扫码绑定后才能继续」),
  `:228` (「主管在飞书里回答你」), `:278` (「在飞书里跟主管说…」); `firstrun/FirstRunSteps.tsx:37`,
  `:266-269`.
- `pet/pet-state.ts:307-310`: 「还没连上飞书」 / 「飞书已连接」.
- `components/SidebarStatus.tsx:51-52`, `components/labels.ts:132`, `components/FeishuSection.tsx`,
  `components/FeishuSetup.tsx`; dev mocks in `dev-bridge.ts:956,1451,1679`.

**CLI.** `packages/cli/src/main.ts:151-153`: `run` refuses without a channel; `:213-214`: `start`
only warns.

**README.** `README.md` / `README.zh-CN.md` lines 7 (badge), 40 (the Herder is also in Feishu), 77
(needs a Feishu account), 85 (first run scans Feishu), 96 (`setup feishu`).

**Tests.** `packages/host/test/pet.test.ts` (refusal test `:295-309`; E2E-PET-APPROVE `:662-711`
builds `new Herd({channel: feed.wrap(new FakeChannel("owner")), binding, ...})`; E2E-PET-CARDS from
`:713`). `packages/host/test/host.test.ts` (a helper near `:41-61` with a `bound` flag;
`petSay`/`petPress` at `:520-545`). `packages/core/test/channel-contract.test.ts`.
`docs/spec/07-delivery.md` rows E2E-PET-APPROVE (`:89`), E2E-PET-CARDS (`:90`), E2E-CHANNEL-DOWN
(`:48`), E2E-OWNER-ONLY (`:50`).

## Design (decided; do not change without the maintainer)

- **Keep the tee and allow the host to attach Feishu later.** `PetFeed.wrap(inner?: Channel)`.
  With a bot already bound at startup, keep existing behavior. Without it, `PetChannel` works alone:
  - `id = "app"`; refs `{channelId: "app", id: <16 random hex>}` (no `:` inside, so `herd.ts:494`
    still parses them);
  - `start` attaches the sink; `stop` detaches; `send` / `update` record the view as today; `pin`
    does nothing;
  - capabilities `buttons`, `free-text`, `update-message`, `pin`.
- **The phone and other computers come later as more views of this app channel**, not as more
  `Channel`s. So no fan-out channel is built here.
- **One owner.** Start with the saved Feishu binding or, if absent,
  `{channelId: "app", ownerId: "app-owner", data: {}}`. At successful attachment switch the
  owner checks in the feed, owner commands and inbox together to the verified Feishu binding.
  Keep earlier audit records intact. Pet input still comes from `"local"`.
- **Bind while tasks run.** Set up the optional bot alongside the current channel. Keep the
  existing Herd, Herder turn, ACP sessions, queue and pending cards throughout. Setup failure
  or cancellation leaves local chat and work available. A late callback from a cancelled
  attempt must have no effect.
- **Share only new messages.** The boundary is successful attachment, not the QR scan. Route
  each message by when it was created, even if delivery is delayed. Keep earlier messages,
  their echoes, cards and subsequent updates local across retries and restarts. Never replay
  history or reissue an old approval. A new report or request from an existing task follows
  the new routing. The first authorized answer closes a shared card in both places.
- **Approval sources do not change.** The pet stays `"local"`. An item that needs a channel approval
  (ADR 0103) cannot be allowed from the pet. Without Feishu there is no channel that can allow it:
  the item waits and the owner can deny or skip it (fail toward the human). Its card must not tell
  the owner to answer in Feishu when Feishu is not bound. Apply the same limits to task details,
  keyboard shortcuts and bulk actions. Keep the existing check in the inbox.
- **Exact approvals (ADR 0124) do not change either.** Without Feishu, `PetChannel` has no
  `exactApproval` flag, so the inbox closes every exact approval as `closed` before sending it (fail
  toward the human). `PetChannel` without an inner channel must never show an exact view: `send`
  and `update` of one throw.

## Scope

**In scope:**

- `PetFeed` / `PetChannel` without an inner channel; the Herd starting without Feishu; owner id.
- The card text for channel-approval items without Feishu.
- Optional bot setup during first run and in Settings. Attach it without stopping work.
- Keep the pet as the only local chat entry. The app can turn the pet off and back on.
- Distinguish bot status from Feishu tool sign-in and grants in App connections.
- New E2E scenarios, ADR 0127 (Proposed), specs 02, 05, 07 and 09, glossary and both READMEs.

**Out of scope:**

- Phone app, remote entries, sync, other computers.
- A fan-out channel for more than one chat app.
- Changing which items need a channel approval, or letting the pet give one.
- Stage 2's private desktop confirmation path and stage 3's independent tool account setup.
  Keep the current sign-in, account grants and per-action choices.
- `agentherd run` in the CLI (still needs Feishu); lark-cli features (still need the Feishu app).
- Unbinding Feishu, a chat composer in the main window, or new tool permissions.

## Commands you will need

```bash
pnpm install
pnpm check
pnpm vitest run packages/host/test/pet.test.ts packages/host/test/host.test.ts
pnpm vitest run packages/core/test
pnpm vitest run apps/desktop/test
pnpm test
```

## Steps

### Step 1: ADR 0127 (Proposed)

Read [ADR 0127](../docs/adr/0127-the-app-is-agentherds-own-channel.md) and confirm that the
implementation keeps tasks running, keeps history local and preserves approval sources.
The proposal is already in the ADR index.

**Verify:** `ls docs/adr/0127-*.md && grep -c "0127" docs/adr/README.md` → the file, and `1`.

### Step 2: The pet works without an inner channel

In `packages/host/src/pet.ts`:

- `wrap(inner?: Channel)`; `PetChannel` with `inner` optional, `id` and `capabilities` as in Design.
- `send` without `inner`: make the ref, `feed.sent(ref, view)`. `update`: `feed.updated(ref, view)`.
  `pin`: no-op. `start`: `feed.attach(binding, inbound => sink(inbound, "local"))`. `stop`:
  `feed.detach`. `setup` without `inner`: throw (nothing to set up).
- Keep the feed attached during bot setup. Route updates and pins for existing `app` refs
  locally even after attachment. Preserve the original controls and expiry of each open card.
  Keep `detach` usable without an inner channel. Only a full stop detaches the feed.
- `inbound()` refusal (`:497`): the text becomes 「主管还没启动」 (the Herd is not running), not a
  Feishu message.

Unit tests in `packages/host/test/pet.test.ts`:

- without an inner channel, `send` of a view with buttons opens a card; `update` without buttons
  closes it; `press` on it delivers `{kind: "action", from: "app-owner"}` with source `"local"`;
  `say` delivers a message; no echo is held;
- refs have `channelId "app"` and ids without `:`;
- replace the refusal test (`:295-309`): before `start`, `say` refuses with the new text;
- without an inner channel, `exactApproval` is not set, and `send` of an exact view throws.

**Verify:** `pnpm vitest run packages/host/test/pet.test.ts` → all pass, including E2E-PET-APPROVE and
E2E-PET-CARDS unchanged.

### Step 3: Start without Feishu and attach the bot while tasks run

In `packages/host/src/host.ts`:

- `restartHerd` no longer returns when `config.channel` is undefined. It builds
  `this.petFeed.wrap(config.channel === undefined ? undefined : this.opts.createChannel(locale))`
  and the binding from Design. It still returns when the host is stopping, and when no Herder model
  is chosen if that check exists elsewhere (keep today's behavior for the model).
- `status()`: keep `channel` as it is (it describes Feishu). Add `herd: {running: boolean}` so the
  app can tell "the Herd runs" apart from "Feishu is connected". Update the API types in
  `packages/host/src/api.ts`.
- `PetView.connected` (`host.ts:1625`): true when the Herd runs, Feishu or not.

When the owner binds the bot to a running Herd, change `setupFeishu` to attach it in place.
Do not call `restartHerd`, stop an agent, replay a prompt or ask the owner to resume. Keep local
input active during setup. Verify the owner and attach the bot before saving the new binding,
accepting Feishu input or reporting success. On failure, report the error through setup and
keep the previous local state. Check queued messages, retries, card updates and pet echoes
against their original destinations.

In `packages/host/test/host.test.ts`, use a fake channel and a mock agent. Start unbound,
assert `status().herd.running` and verify `petSay` reaches the Herder. Bind during an active
task. Check that the same agent session continues and completes once.
Cover cancellation, failed attachment and a successful retry. Check that non-owner input is
dropped and only the current binding can answer new Feishu cards.

**Verify:** `pnpm vitest run packages/host/test` → all pass.

### Step 4: Channel-approval items without Feishu

- Read how `inbox.ts:657-665` and `itemBody(..., true)` (`inbox.ts:106`) word a channel-approval card,
  and which texts in `packages/core/src/texts.ts` they use.
- When the Herd's binding is the app binding, the card says that this action needs a confirmation
  that cannot be given here, and offers deny and skip; it does not mention Feishu. With Feishu bound,
  the card is as today.
- Keep `inbox.ts:564-569` as it is.

Test (core or host): with the app binding, an item added with `approval: true` shows no 「飞书」 in
its card; `allow` from the pet is dropped with audit `channel-approval-required`; `deny` closes it.
Check that neither a task detail button, a shortcut nor a bulk answer can grant this request.

**Verify:** `pnpm vitest run packages/core/test packages/host/test` → all pass.

### Step 5: Desktop app

- `store.ts:225-228`: onboarding needs a Herder model only.
- Keep the optional Feishu bot step between figure selection and model setup. Offer scan and
  skip. Skipping cancels a pending scan and continues to model setup. Explain that the owner
  can chat in the pet and bind the bot later in Settings.
- `pet-state.ts:307-310`, `SidebarStatus.tsx:51-52`, `labels.ts:132`: show the Herd's state from
  `status.herd.running`; show Feishu's state only when Feishu is bound.
- Keep the existing Show desktop pet switch in Settings. Turning the pet off hides the chat
  without stopping the Herd. Turning it back on restores access to the same conversation.
  Update the pet's offline and empty states in `Pet.tsx` so they never require a bot.
- In `FeishuSection` label the optional **Feishu bot** in Settings. Show its binding and
  connection for chat, reports and approvals. Explain before binding that only new messages
  will be shared and running tasks will continue.
- In `pages/connections/ConnectionDrawer.tsx` show **Feishu tools** under App connections.
  Show the tool account and granted access to documents, calendars and other actions separately.
  Bot setup grants no user scopes. Signing out of the tools leaves the bot connected.
  When `lark-cli` has no app configured and needs the bot's app credentials, explain the
  prerequisite and point to Settings. Keep the existing sign-in and grant flow.
- Update `dev-bridge.ts` mocks.

**Verify:** `pnpm vitest run apps/desktop/test` → all pass (update `pet-state.test.ts` and first-run
tests for the new texts). Manual: `pnpm --filter @agentherd/desktop dev` with an empty
`AGENTHERD_HOME`: finish the first run without Feishu, send a message in the pet, get an answer.
Turn off the pet, reopen it from Settings and continue the conversation. Check the bot and
tool account states separately. Record the result in `plans/README.md`.

### Step 6: E2E scenarios

Add rows to `docs/spec/07-delivery.md` and their tests:

| ID | Behavior |
| --- | --- |
| E2E-APP-NO-FEISHU | Without Feishu the Herd starts; a message in the pet reaches the Herder and its answer shows in the pet; a mock agent's permission request is allowed from the pet (ADR 0127) |
| E2E-APP-CHANNEL-APPROVAL | Without Feishu an item that needs a channel approval cannot be allowed from the pet and can be denied; its card does not mention Feishu; an exact approval closes as `closed` without being shown (ADR 0127, ADR 0103, ADR 0124) |
| E2E-APP-FEISHU-LATER | Bind with a mock task running. The same agent session finishes once without a restart or resume prompt. Both entries receive its new report. The first valid answer to a new shared card closes both copies. |
| E2E-APP-FEISHU-HISTORY | Queue a message and open a local card before binding. Delay delivery across binding. Old messages, echoes and card updates stay local, even on retry or restart. Binding preserves the open card's actions. A closed card stays closed. |
| E2E-APP-FEISHU-CANCEL | Cancel a scan or fail to connect. The pet still works, the same task continues and a late callback cannot bind the bot. |
| E2E-APP-PET-REOPEN | Skip bot setup, chat, turn off the pet, then reopen it from Settings. The conversation and running task remain available. |
| E2E-APP-FEISHU-TOOLS | Bind the bot while tools are signed out. No tool access is granted. Sign in to the tools and sign out again. Bot chat still works. |

Update E2E-PET-APPROVE (`:89`): "a stopped channel is refused" becomes "a stopped Herd is refused".

**Verify:** `pnpm test` → all pass.

### Step 7: Docs

- Spec 05: describe the app channel, live binding, delivery of new messages, owner checks
  and approval sources. Spec 02 §1: show the pet as the local chat entry. Spec 09: distinguish
  the bot from Feishu account sign-in and tool permissions.
- Glossary: define **Channel** as the way the Herd talks with the owner through the pet or
  a bound chat app. Keep the desktop window's management role clear.
- `README.md` and `README.zh-CN.md`, same commit: Feishu optional (lines 7, 40, 77, 85, 96 on
  `fa5b784`).
- Master document: add a progress line.

**Verify:** `pnpm check` → passes.

## Test plan

- Unit: `packages/host/test/pet.test.ts` (Step 2), `packages/host/test/host.test.ts` (Step 3), the
  channel-approval test (Step 4), desktop tests (Step 5).
- E2E: run every scenario in Step 6, plus E2E-PET-CARDS and E2E-OWNER-ONLY.

## Done criteria

- [x] With no Feishu binding, the Herd runs and the owner talks to it in the pet.
- [x] Binding keeps running tasks in their original sessions. Failed or cancelled setup leaves local work intact.
- [x] The bot receives only new messages and eligible cards. Earlier content stays local.
- [x] The owner can reopen the pet from Settings. Bot and tool access have separate status and controls.
- [x] Channel-approval items still cannot be allowed from the pet.
- [x] First run completes without Feishu.
- [x] ADR 0127 in the index. Specs 05, 02, 07, 09, glossary and both READMEs updated.
- [x] `plans/README.md` state updated; a progress line in the master document.

## STOP conditions

- Binding would require stopping the Herd, replacing a live session or sending local history.
- Core would need a second owner, new capability checks, weaker source checks or changes beyond the binding,
  delivery routing and card presentation described above.
- A test shows the pet can allow a channel-approval item, or a change would allow it.
- A ref is parsed somewhere other than `herd.ts:494` in a way the `app` refs break.
- Starting the Herd without Feishu fails for a reason other than the channel (for example the
  Herder model or mailbox sources assume Feishu).
- A check fails twice after a fix attempt.

## Maintenance notes

- `PetFeed` / `PetChannel` keep their names to keep the diff small; renaming them to `AppFeed` /
  `AppChannel` is a later refactor.
- Keep ordinary pet approvals. Review the private confirmation path separately before giving
  any desktop entry more authority. Device pairing and signed answers belong to the multi-device work.
- Owner id `app-owner` identifies local input while unbound. It grants no tool access.
  When several devices join (phase 1), each device's inbound is
  checked against the herd's paired devices, not against one id.
