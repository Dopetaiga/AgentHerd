# Mailbox reliability and self-management

**Status** — Proposed on 2026-12-23 in [issue #282](https://github.com/zszz3/AgentHerd/issues/282).
This is a design for review. Implementation needs separate approval in the issue.

## 1. What the owner experiences

> Watch this page and tell me as soon as the registration time changes.

**Set up.** With permission to read the page, the Herder shows the sentence it found,
“Registration opens Friday at 9 am”, the URL, the check interval and where alerts will go.
On confirmation the mailbox saves the first reading quietly.

**Lose contact.** The 9:00 check succeeds. At 9:10 the site goes offline. The mailbox keeps
the last good value. After three failed checks it tells the owner once.

> I haven't been able to check registration since 9:10. I last read the page at 9:00.
> I'll try again at 9:40.

**Recover.** At 10:00 the page is back. The mailbox sends one update with the source link.

> Registration moved from Friday at 9 am to Friday at 3 pm. I could read the page again at
> 10:00. I may have missed intermediate changes.

The owner's explicit rule lets code send this update even if the model is offline.
If Feishu is down the letter shows “Waiting to retry”. Once Feishu accepts it the label
changes to “Accepted by Feishu”. The owner's reading status remains unknown.

**Ask for help.** If a redesign puts registration and payment times side by side and the
reader cannot distinguish them, the Herder shows both candidates and asks which to track.
It keeps the old value until the owner decides.

The owner can ask “Which watches need me?” or “Why didn't I hear about yesterday's PR?”
The answer uses the last verified read, any gaps, the filing decision and delivery history.
The existing mailbox page shows the same facts next to each source and letter.

## 2. Why now, and how this helps future goals

Two Windows checks with a real Herder model and local delivery exposed different gaps.

| Observation | Where the distinction is lost today |
| --- | --- |
| A test page went offline. The generated command caught the error and returned an empty list with exit code zero. | [The script runner](../../packages/host/src/mailbox-sources.ts) can establish that the command finished. Its output alone cannot prove the page was read. |
| A low disk alert was filed as `now`. The model connection then failed. The owner saw an error and missed the alert. | [Mailbox.deliver](../../packages/core/src/mailbox.ts) sets `sent_at` before the Herder turn. [The desktop](../../apps/desktop/src/renderer/src/mailbox.ts) treats `now` as having told the owner. Neither records channel acceptance. |

There is also a risk visible in the generic check path. It keeps at most 20 new letters per
look but can remember every returned ID. For a source returning 35 new items at once,
15 could be skipped. Test this separately from GitHub's existing paging behavior.

The [repository follow-up design](2026-12-21-long-term-goals-design.md) already gives the
mailbox a useful job. A `github` source follows contributions to a repository. A `work`
source follows assignments and review requests. Both need to tell a quiet day from an
unreadable repository and a pending alert.

A future goal such as “ship the release when reviews are complete” could use the same evidence.
During a gap it would know to recheck the PR before advancing. A channel receipt alone could
never establish that a review happened. The mailbox owns observations and delivery. Deciding
what counts as progress belongs to the goal. This proposal adds no goal records, planner,
sidebar or release automation and leaves the scope of [#266](https://github.com/zszz3/AgentHerd/issues/266)
unchanged.

## 3. Where the work lives

Keep the [existing mailbox](../spec/04-herder.md#mailbox) on the computer where the source
was created ([ADR 0130](../adr/0130-each-device-has-its-own-herder.md)). Checks stop when
that computer is off. On restart the mailbox reports what it can recover.

```text
Owner request
  Herder      Choose a source, preview the rule, propose changes
  Core        Check permission and schedule the active revision
  Host        Read the source and return evidence, events and a cursor
  Core        Commit letters, pending actions and progress together
                |-- Explicit alert or due reminder     -> template
                |-- Ordinary letter                    -> Herder filing or digest
                |-- Offer, trial, task or timer        -> existing intake or timer flow
  Outbox      Send owner messages and record the outcome per destination
  Desktop     Show source health, pending work and delivery history
```

- **Herder** uses the existing [mailbox tools](../../packages/herder/src/mailbox-tools.ts).
  Let it inspect redacted run history and propose a repair. Keep source edits in owner turns.
  An external letter cannot change a source, approve access or issue instructions.
- **Host** uses an existing source where possible. Add constrained reads for common needs
  such as a field on a page, directory entries or free disk space. Code can verify what it
  read. Keep custom commands for needs outside those readers.
- **Core** extends `Mailbox` and [MailboxStore](../../packages/core/src/mailbox-store.ts).
  The scheduler owns retries and budgets. The [Outbox](../../packages/core/src/outbox.ts)
  remains the only transport retry loop.
- **Desktop** shows history, version differences and available actions in source and letter
  details. Route approvals through the owner's existing decision surfaces and respect
  channel restrictions ([ADR 0127](../adr/0127-the-app-is-agentherds-own-channel.md)).

## 4. What the Herder may manage

### A preview runs real code

Use the same permission check before `mailbox_try`, manual checks, scheduled runs, diagnostics
and rollback. Run the guard list before rules or models. Only the owner can grant access.
An error, timeout or unclear permission decision goes to the owner
([ADR 0007](../adr/0007-tiered-decisions-fail-open-to-human.md)). Preview uses separate state.
It cannot advance the live cursor, send a letter or start a task.

For constrained reads, enforce the approved operation, path or network destination in the
host, including resolved targets and redirects. For a custom command, show the redacted
command, interpreter, working directory, frequency and risk. A shell can exercise the
user's privileges. A description of intended access provides no isolation. Ask separately
for a single preview and recurring execution. The existing [intake trial](../adr/0064-permission-follows-the-work-and-intake-starts-on-trial.md)
only covers starting work from letters.

Bind permission to an immutable revision. Check script content and declared dependencies
before use. Pause on drift or when required checks cannot be made. Reject embedded secrets.
Changing a command, extending access or changing what counts as a match requires owner
confirmation. On revocation, stop future runs, cancel active reads where possible and
discard late results. Show pending letters and reminders before confirming deletion.

### Recovery rules

| Condition | Automatic action | When to involve the owner |
| --- | --- | --- |
| Timeout or rate limit | Back off or honor the service's retry time. Retain progress. | Report a continuing outage once, then update that incident on recovery. |
| Expired login or denied access | Stop repeated attempts. Keep the last good read. | Ask the owner to reconnect or authorize access. |
| Missing or ambiguous field | Compare candidates within the authorized data and propose a change. | Show a before and after preview. Wait for confirmation. |
| A new revision fails | Roll back a constrained read only if the owner allowed rollback, the old grant is valid and progress is compatible. | Pause for custom commands, revoked grants or incompatible state. |
| Model unavailable | Keep checking. Queue ordinary letters and send explicit alerts. | Escalate uncertain actions. Never infer approval. |

Start with failure codes, elapsed time and validation results. Allow at most one optional
model diagnosis per incident by default. Pass only redacted evidence. Report an unknown
cause when it cannot be established.

## 5. What a check proves

Track the last attempt, the last verified observation and the last complete scan separately.
A quiet source can be healthy for months. The age of its last letter says little about it.

| Result | Evidence and progress |
| --- | --- |
| Verified | The reader reached the intended resource and validated the required data. A valid empty search is a successful read. Keep the previous and current values needed to explain a change. |
| Partial | A page or batch is complete. Commit its events and continuation together. Keep the previous full coverage time until the scan finishes. |
| Unverified | A legacy command completed. Keep its private state under the script contract, label the read unverified and leave verified coverage unchanged. |
| Failed | A timeout, login page or missing required field leaves the last good value and cursor intact. |
| Skipped or paused | Record the reason separately. A deliberate skip does not count as a failure. Pause suspends overdue checks. Muting affects notifications only. |

Keep the existing one notice after three consecutive failed looks per mailbox source.
Also check due times independently so a stuck run cannot hide behind a missing result.
By default, mark a source overdue after two missed intervals. Group symptoms into one
incident per source. Keep this separate from the pull request monitor's
[SourceHealth](../adr/0050-tell-the-owner-when-a-source-stops.md).

### Bound the work

- Let up to three sources run concurrently by default, one run per source. Timers and
  outbox retries must be able to proceed while a slow reader waits.
- Keep the command limits of 60 seconds and about 1 MB of output, and the source state limit
  of 64,000 characters. Bound captured errors too. Terminate the process tree on overrun.
  Pause and report if cleanup cannot be verified.
- Bound host reads by pages and elapsed time, including the silent first scan. Explain the
  expected cost before a large scan. Record the scan start and catch up changes since then
  when the source supports it. State any limits on historical coverage.
- Process up to 20 new letters in a batch. Keep a continuation for a paged source. For
  a single response, persist the remaining events before committing the source's new
  state. Only mark durable events as seen after the baseline. If storage is exhausted,
  retain the old cursor and surface the backlog. History pruning must protect pending work.

## 6. From observation to delivery

Keep `sort`, `offer`, `trial` and `auto`. Record an explicit immediate alert condition only
when the owner asks for one. Show the rule at setup, for example “free space falls below
45 GB”. A second crossing after recovery is a new occurrence. Repeated readings below the
threshold belong to the same occurrence.

1. **Capture.** In one `Store.transaction`, save the letters or remaining batch, the
   required actions and the new progress. Remove a due reminder from source state only
   when its action is durable. A write failure leaves progress unchanged and raises a
   local storage error.
2. **Decide.** For an explicit alert or due reminder, code can render a safe message.
   For ordinary letters, persist the Herder's filing decision. If a turn fails before
   filing, keep undecided letters pending with a visible age. If it fails after `now`,
   use a redacted template for those letters. Keep `noted` letters quiet. Track the
   members of each digest until acceptance.
3. **Queue once.** Have the [Herder](../../packages/herder/src/herder.ts) return the
   covered letter IDs and message for a mailbox turn. Core claims the corresponding
   actions once, including when a late reply races the template. Insert the delivery
   and its outbox row together before sending. Preserve the destination selected at
   enqueue time. Binding Feishu later cannot forward old local messages.
4. **Settle.** Record channel acceptance and remove the outbox row together. Show the
   result separately for each destination. Keep the existing backoff for known failures.
   At the 24-hour limit retain a visible failed delivery with a manual resend action.
   Recheck whether a delayed GitHub reminder is still due before sending. An unreadable
   repository keeps it pending. A settled item cancels it.
5. **Recover uncertainty.** A crash after sending can leave the outcome unknown. Retry
   with the same key only within a known channel deduplication window. Feishu's window
   is one hour under [ADR 0115](../adr/0115-outside-actions-are-recorded.md). Outside
   that protection, show the risk of a duplicate and ask before resending.

Track starting work and running a timer separately from sending a message. On restart,
look up the existing task or execution receipt by action ID. If the outcome is uncertain,
ask the owner. Resending a notification must never run the underlying action again.

## 7. Local records and upgrade

Use the existing `herd.db`. These are proposed records. Each new table has an explicit
primary key and participates in the [change log](../adr/0129-herd-db-changes-are-kept-in-an-append-only-log.md).

| Record | What survives a restart |
| --- | --- |
| Source and `mailbox_runs` | Active revision, due time, coverage, incident and cursor. Each run has an ID, revision, outcome, counts, duration and redacted error. Bound history while retaining unresolved incidents. |
| `mailbox_revisions` | Source and version, configuration, content digest, permission scope, previous working revision and state compatibility. Use references for credentials. |
| `mailbox_actions` | Action ID, related letters, state, claim expiry and task reference. Deduplicate by source, stable event ID, action kind and occurrence. |
| `mailbox_deliveries` | One row per message batch and destination. Link the included actions, outbox ID, channel reference, acceptance time and failure reason. |

On restart reconcile receipts first. Reclaim expired filing work, revalidate reminders
and then resume due checks. Reject writes from superseded revisions. Keep progress across
compatible versions with the same target and event identity. A different target starts
a fresh baseline and retains the old history.

Keep existing built-in source settings and progress. List affected custom commands on
upgrade and pause those without a verifiable grant until the owner reviews them. Preserve
historical filing decisions, show “No receipt recorded” and avoid replaying old messages.
Apply [redaction](../spec/06-security.md) to stored data, logs, cards and model inputs.

## 8. How to verify the design

These are proposed acceptance checks. Use a fake clock, `mock-agent` and `channel-fake`
with the existing mailbox, host, Herder, store, outbox and desktop tests.

| Exercise | Expected evidence |
| --- | --- |
| Take the page offline, return a login page, then restore a changed sentence. Run a command that hides its own error. | One outage notice, a visible gap and the complete old and new sentences. Command completion alone never advances verified coverage. |
| Disconnect the model before filing, after `now` and during an explicit disk alert. | Pending ordinary letters, one fallback for the filed alert and an independent threshold alert. |
| Stop before and after capture, enqueue and channel acceptance. Repeat beyond the deduplication window. | No false receipt. Uncertain retries require a decision when unprotected. Resending never duplicates work. |
| Return 35 new events, restart after 20, prune history and answer a PR while offline. | All 35 survive once each. The obsolete reminder stays silent. |
| Change a script before preview, revoke during execution and attempt rollback. | No unauthorized run, live cursor change from preview, stale write or restored permission. |
| Stall a reader, exceed output limits, rate limit another and resume from sleep. | Other sources and timers run. Limits, gaps and partial progress remain visible. |
| Upgrade a populated database and compare it with a fresh store. | Check change log replay, preserved cursors, review of old commands and no replay of historical alerts. |

Repeat the page, disk, PDF and GitHub scenarios with a real model. Verify Feishu acceptance
and duplicate handling separately from local delivery. Record the platform and which
failures were simulated when reporting results.
