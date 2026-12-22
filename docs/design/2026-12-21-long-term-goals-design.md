# Long-term goals and autonomous follow-up

**Status** — Proposed on 2026-12-21 in [issue #266](https://github.com/zszz3/AgentHerd/issues/266).
The maintainer approved phase 1, repository follow-up, on 2026-12-21. Research and releases wait
until phase 1 has been used for a while. The examples below illustrate the proposed behavior.

| Phase | Scope | State |
| --- | --- | --- |
| 1 | [Repository follow-up](#41-phase-1-extend-the-mailbox) in the existing mailbox | Approved |
| 2 | Ongoing research, with the first goals | Deferred. Needs its own approval. |
| 3 | Releases | Deferred. Needs its own approval. |

Each phase is built and accepted on its own. A later phase may change after the earlier one
has been used.

The owner can hand the Herder a month of work across several agents and projects. Some days
there is work to do. On others, the next step depends on a reply or a build. The Herder keeps
track of what it is waiting for, asks when a decision matters and picks up where it left off
after the owner answers. The owner can change or cancel the goal at any time.

## 1. What the owner experiences

### Ship a release (phase 3)

> Help me ship AgentHerd v1.0 this month. Release Windows and macOS together.

The Herder looks at the repository, open issues, development plans and active tasks. Suppose
it finds two bugs that people are already fixing. It proposes the following plan.

> I can ask Codex to build the Windows installer, follow the two fixes and arrange clean
> installation tests once they land. I need your signing certificate for macOS. I'll bring
> you the results before you decide whether to publish.

The owner agrees.

**Day one.** The Herder starts the installer task through the usual task flow. It follows the
two existing PRs so nobody starts the same work twice.

**Day three.** The agent reports that the installer is ready. The evidence shows a successful
build. Can someone install it on a clean machine? The agreed test finds that the app fails to
start without Node.js.

**Day five.** The certificate is still missing. When that begins to put the release date at
risk, the Herder gets in touch.

> The Windows fix passed the clean install test. If the certificate doesn't arrive by Friday,
> we may miss the joint release. Should we wait or ship Windows separately?

The owner replies, “Keep the joint release. I'll have the certificate on Friday. Carry on
with the rest.” The Herder schedules a Friday check and continues preparing the release notes.

**Before publishing.** The owner asks, “Can we ship?” The Herder shows both installers,
their test results, the merged fixes and the release notes. After the owner authorizes
publication through the usual controls, the Herder checks the release page and verifies both
downloads before it marks the goal complete.

### Follow contributions to a repository (phase 1)

> Tell me about new issues and PRs in my repository. Skip my own submissions.

The [mailbox](../spec/04-herder.md#mailbox) already discovers issues and PRs. An author filter
on the connected GitHub account would cover this request. The owner might then add a goal.

> If it's still open and I haven't replied two days after it was opened, remind me once.

Three external PRs arrive on Monday. The owner reviews one on GitHub on Tuesday. The author
closes another. On Wednesday the Herder checks the latest state and mentions only the third.
On Friday the owner can still ask “Who is waiting for me?” Sending the reminder records
delivery. A response or closure settles the item.

### Research a topic over time (phase 2)

> For the next month, follow personal agents. Compare new developments with what AgentHerd
> already does and tell me what is worth borrowing.

The Herder confirms which projects to watch. It keeps one research document up to date,
checks prior findings and respects directions the owner has ruled out. A relevant update
might read as follows.

> We had trouble telling whether a finished installer had ever been tested. This project
> asks for a test result tied to the specific build. That could help with our release checks.

The finding links to the source and the comparison. At the end of the month the Herder
delivers a summary. Extending the research is the owner's choice.

## 2. What a goal adds

A **goal** keeps four things together across conversations and task runs.

| Question | Example from the release |
| --- | --- |
| What did the owner ask for? | Ship both platforms together by the end of the month. |
| What can we verify? | The fixes merged and the Windows install test passed. |
| What moves the work forward? | Check for the certificate on Friday. |
| What would count as finished? | Both current builds pass installation, the owner approves publication and both downloads work. |

A one-off request can stay a task. A request for new PR notifications can stay a subscription,
and so can a single reminder about each item, which is why phase 1 needs no goal.
A goal is useful when the Herder owes the owner follow-up after the first report. Keep live
progress with the goal, outside [long-term memory](../spec/08-herder-interaction.md).

## 3. When to check again

The Herder chooses from observations the installation supports. The owner sets constraints
such as the deadline and the two-day reminder. Code keeps the next check even when the
conversation has moved on.

| What changes | What the Herder needs to establish |
| --- | --- |
| An installer task ends | Does the result include installation evidence? |
| A fix merges | Does the candidate build contain that fix? |
| Friday arrives | Is signing still blocked? |
| The owner explicitly chooses Windows first | Which checks can now proceed, and what remains for macOS? |
| The computer comes back after two days | Which facts changed while it was off? |

These are examples. The inputs are time, source observations, task outcomes and owner
decisions. If installation results are unavailable, say so and ask how to verify them.
Every outstanding item must have a linked task, an observable event, a due check or a
decision awaiting the owner. An idle poll needs no model call.

## 4. Architecture

Phase 1 extends the mailbox. The goal machinery in 4.3 to 4.7 belongs to phases 2 and 3 and
is not built in phase 1.

### 4.1 Phase 1: extend the mailbox

The mailbox already has a clock, a GitHub `work` source, stored letters and per-source state.
That is enough for “skip my own” and “remind me once”.

| Changes | Stays as it is |
| --- | --- |
| A `work` source can skip issues and PRs the owner opened. | No `GoalTracker`, no `reviewGoal` and none of the three goal tables. |
| A `work` source can remind the owner once about an item still waiting after two days. | No schema change. The source's existing `state_json` keeps what is waiting and what is settled. |
| Before a reminder, code reads the latest state from GitHub. A closed item, or one the owner commented on or reviewed, is settled without a message. | New letters are still sorted, offered or started as the source says. A reminder never starts work. |

Both settings are off for existing sources until the owner turns them on. Code finds, checks
and sends the reminder without a model call. With nothing new and nothing due, a look sends
nothing. If GitHub cannot be read, the look fails, the item keeps waiting and the mailbox's
usual failure notice applies.

`work` covers issues assigned to the owner and PRs that request their review. The
[scope agreed in #266](https://github.com/zszz3/AgentHerd/issues/266#issuecomment-7960199021)
also includes `github` sources, even for unassigned issues and PRs with no review request.
Each repository source has separate owner and bot filters and a configurable reminder
delay in whole hours (default 48). The two source kinds share the GitHub response check.

### 4.2 Alternatives: extend what exists

| Existing part | What it covers | What is missing for a goal |
| --- | --- | --- |
| Mailbox sources | New items, seen IDs, state between looks | Enough for phase 1. It has no check that depends on another check or on a task's result. |
| Mailbox timers | Wake the Herder with fixed words at a set time | Every run is a model turn, even when nothing changed. A timer keeps no evidence and does not know when the work is finished. |
| `Open objectives:` in fold summaries | Keeps unfinished requests in the conversation | It is text for the next turn. It has no clock, and code cannot check it. |
| [GitHubWatch](../../packages/core/src/github-watch.ts) | Follows the PRs that tasks opened | It does not follow other people's contributions or work outside GitHub. |

Phase 1 is therefore an extension of the mailbox. Before phase 2 starts, compare a mailbox
source plus one kept document with the goal design again. Build `GoalTracker` only if phase 1
shows a need for linked checks, evidence or an agreed finish.

For phases 2 and 3, add a proposed `GoalTracker` to `packages/core`.
[Herd](../../packages/core/src/herd.ts) starts and stops it alongside the mailbox and PR watch.
They share a clock and a database.

**The Herder proposes the next step. The tracker remembers when to act and checks the
result.** Routine checks continue even when the owner sends no messages. Bring the same
Herder back in when a finding needs interpretation, the plan needs to change or a summary
is due.

### 4.3 Components

```text
Pet or Feishu --> Herder --> HerderHost ------+
                                              |
Task outcomes, PR changes, letters, clock --> GoalTracker
                                              |
                 +----------------------------+
                 +--> GoalStore --> herd.db
                 +--> Host reads builds, sources and documents
                 +--> HerderPort queues a review by the Herder
                 +--> Outbox delivers a notice to the owner
```

| Part | Reuse | Proposed change |
| --- | --- | --- |
| `packages/herder` | One conversation, serialized turns and task tools | Propose conditions, explain progress and handle a restricted review request. |
| `packages/core` | Tasks, mailbox, PR watch, clock, approval pipeline and outbox | Match events to conditions in `GoalTracker`. Keep progress and pending work in `GoalStore`. |
| `packages/host` | Local GitHub sign-in, `gh`, source adapters and documents | Verify accounts, responses, revisions, builds and artifacts. Supply research sources and document revisions. |
| Pet and Feishu | Existing conversation and cards | Show progress and evidence. Let the owner confirm, pause, resume or cancel a goal. |

### 4.4 State in herd.db

Phases 2 and 3 use three tables. A goal has several checks. A check can depend on another
check or wait for a task, an external object or owner confirmation.

| Proposed table | Primary key | What it keeps |
| --- | --- | --- |
| `goals` | `id` | Redacted owner request, state, deadline, agreement revision, reviews used today, source and output document references |
| `goal_checks` | `(goal_id, id)` | Kind, linked subject, dependencies, state, next check time, evidence references and revision |
| `goal_notices` | `key` | Goal ID, outbox message ID and delivery state |

Every new table needs a primary key. Without one, the change log cannot record its rows
([ADR 0129](../adr/0129-herd-db-changes-are-kept-in-an-append-only-log.md)).

For example, the owner wants to try the Windows installer after the fix lands. The PR has
merged and the build is running.

| Check | Evidence | State | Next step |
| --- | --- | --- | --- |
| C1. The specified PR merged | Repository, PR number and merge commit B | Satisfied | Pass B to C2. |
| C2. Windows build for B succeeded and has an installer | Workflow, commit B, run and artifact IDs | Waiting | Read the run and artifact when due. |
| C3. The owner tested that installer | Confirmation tied to the artifact from C2 | Waiting for C2 | Ask the owner when the installer is available. |

If a patch replaces the candidate, preserve the old evidence and invalidate checks that
depend on the replaced artifact. A confirmation for the old installer cannot pass C3 for
the new one.

For repository maintenance, key each contribution by repository and number within its
goal. Store reminders separately from responses. For research, identify material by source
and item ID. Link each finding to the same document and its revision. If document history
is unavailable, disclose that limit and verify the current document before reporting an
update. See [ADR 0108](../adr/0108-documents-the-owner-reads.md).

A goal can be active, waiting for the owner, paused, completed or cancelled. A release
requires evidence for every required check. A repository watch stays active with an empty
list. A time-limited research goal ends once the agreed summary has been delivered.

### 4.5 From a change to the next action

1. **Agree on the goal.** Show the owner the scope, conditions and expected actions. Check
   for circular dependencies and unavailable sources. If the build cannot be read, agree
   on manual verification or ask for the missing information. Save the confirmed terms.
2. **Find affected checks.** A task outcome, PR change or new letter marks matching checks
   as due by subject ID. Time-based checks use the shared clock. Coalesce multiple changes
   to the same check and persist pending work before signaling the Herder.
3. **Verify.** Read only the relevant facts. When C1 passes, look up C2 directly. A failed
   build may need the Herder to interpret the error and propose a repair.
4. **Act within the agreement.** Continue the agreed work, update the document, schedule
   another check or ask the owner. Changes to the goal, extra tasks and wider access need
   the owner's decision. Bind answers to the goal, revision and relevant artifact.

The design depends on four connections to existing code.

- **Task results.** [TaskRunner.runTurn](../../packages/core/src/task-runner.ts) can relay a
  reply, send a report or continue background work. Signal a check when a run reaches a
  final outcome, including failures and quiet reports. Identify the task and run so a
  duplicate event cannot count as another result. A successful install still needs its
  own evidence.
- **Herder reviews.** [Herder.event](../../packages/herder/src/herder.ts) holds events for
  the next owner message. Add `reviewGoal` to [HerderPort](../../packages/core/src/herder-port.ts)
  to queue a restricted turn with the current goal, outstanding checks and relevant
  evidence. The Herder can propose a wait, a question or a task. Core validates the
  proposal against the current agreement. A review has no owner authority.
  Each review is a model call that reads outside content, so code limits it to three a day
  for one goal and ten a day for all goals, by local date. The count is saved before the call,
  so a restart does not reset it. Over the limit, changes stay pending and are merged into one
  review the next day. Checks by code continue. If a deadline falls before that review, code
  tells the owner that the goal needs attention. A turn the owner starts does not count.
- **Build evidence.** [GitHubWatch](../../packages/core/src/github-watch.ts) follows a
  task's PR and its head checks. A merge can yield a different commit. The host needs to
  match the merge commit, workflow run and installer artifact. An empty failure list does
  not establish that a downloadable installer exists.
- **Mailbox observations.** The [GitHub adapter](../../packages/host/src/mailbox-sources.ts)
  currently reads 30 mixed entries and [Mailbox](../../packages/core/src/mailbox.ts)
  delivers at most 20 new ones per look. When the owner asks for every match, page back to the last
  complete boundary. Persist each batch with its progress and deduplicate by stable ID.
  Compare the author with the bound GitHub account before notifying. At reminder time,
  check for closure, a public comment or a submitted review by that account. For research,
  compare new material with existing features and prior findings. Verify the document
  update before marking a finding handled.

### 4.6 Recovery and duplicate work

| What happens | Response |
| --- | --- |
| The computer restarts after time offline | Reconcile open checks with current facts. Combine missed checks and reconnect to existing tasks. Surface gaps in what can be read. |
| The same observation arrives twice | Key a notice by goal, check, evidence revision and purpose. Create one local request to test a given installer. |
| A crash occurs between recording progress and sending | Commit progress, notice and pending outbox row in one [store transaction](../../packages/core/src/store.ts). Split durable enqueue from [Outbox.send](../../packages/core/src/outbox.ts) and send after commit. Reuse the delivery key within [channel limits](../adr/0115-outside-actions-are-recorded.md). |
| A lookup finishes after a pause or edit | Compare the goal and check revisions before committing. Discard stale results. Pausing follow-up leaves independent tasks alone. |
| A read times out, evidence is missing or a proposal is unclear | Preserve known progress and ask the owner. Keep the goal unresolved. Never grant access or repeat an uncertain outside action. |

### 4.7 Authority and devices

Show the projects, sources, planned tasks and acceptance conditions when the owner confirms
a goal. The Herder tracks work, checks results and arranges document updates within existing
permissions. Keep the [approval pipeline](../spec/04-herder.md#3-approval-pipeline) and
[trust boundaries](../spec/06-security.md). Only the owner can change the agreement.
An approved goal grants no extra permissions. External comments, logs and reports are
untrusted evidence. Redact secrets before storage, model calls and delivery. The Herder
cannot approve a release, merge or send on the owner's behalf.

On one computer, that computer manages the goal and runs background checks. Under the
[multi-device design](2026-12-18-one-herder-many-devices-design.md), a goal belongs to the
computer whose Herder agreed on it: that computer writes the agreement, records checks and
sends notices. A task stays on the computer that runs it. Only one computer handles a given
background check. Respect each entry's
[card and approval restrictions](2026-12-20-desktop-approvals-and-app-accounts.md).

## 5. How to verify the design

Accept each phase separately. For each one, the owner should be able to see what triggered a
decision and what supports the outcome.

| Phase | Exercise | Expected result |
| --- | --- | --- |
| 1. Repository | In a `work` source, include the owner's PR and three external PRs. The owner reviews one, another closes and one is still open after two days. | Announce only external contributions. Remind once about the outstanding PR. Continue watching. |
| 1. Repository source | Watch unassigned issues and PRs with both author filters enabled and a custom delay. | Exclude the owner and bots. Check the current state before reminding once. Another maintainer’s reply does not count as the owner’s. |
| 2. Research | Supply a repeated finding, an existing feature and a useful new development during the month. | Record the new comparison with its source in the same document. Avoid repeat suggestions. Deliver the closing summary and stop unless the owner extends the goal. |
| 3. Release | An agent finishes before merge. Build B replaces tested build A. The owner confirms B and authorizes publication. | Wait for the merge. Ask the owner to confirm B again. Complete the goal only after the owner confirms the release. |

Release comes last because AgentHerd cannot see today whether an installer works on a clean
machine, whether the signing certificate is valid or whether an installer matches a commit.
The first version of phase 3 only reminds the owner of these items and records their answer.
It does not judge them. Automatic evidence can replace an answer once the host can read it.

Phase 1 also covers these conditions.

- **Offline past the deadline.** Read the current state first, then remind at most once.
- **GitHub cannot be read.** Send no reminder. Keep the item and try again on the next look.
- **Nothing new and nothing due.** Make no model call and send nothing.

Exercise phases 2 and 3 under these conditions as well.

- **Two days offline.** Recheck current facts before sending anything. Reuse existing tasks.
- **Pause or edit during a check.** Reject stale results. Resume under the current terms.
  Cancellation prevents new work for the goal.
- **Unavailable evidence or insufficient access.** Explain the blocker and what the owner
  can decide. Keep the work open and preserve the existing approval requirements.
- **Nothing new and nothing due.** Make no extra model calls, start no agents and send no
  empty updates.
- **Too many changes in one day.** Stop at the review limit, keep the changes and review them
  together the next day.
