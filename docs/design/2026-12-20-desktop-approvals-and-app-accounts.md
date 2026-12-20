# Desktop approvals and app accounts

Status: Proposed on 2026-12-20. Only the first stage belongs to
[Plan 021](../../plans/021-the-herd-runs-without-feishu.md) and
[issue #260](https://github.com/zszz3/AgentHerd/issues/260). These stages describe approvals
and app access within the [multi-device design](2026-12-18-one-herder-many-devices-design.md).
They do not change its phase numbers or require a sync server.

## Three separate decisions

| Question | What AgentHerd checks |
| --- | --- |
| Who is giving an instruction or answering a card? | The owner and the source of the input. A bound bot checks the Feishu sender. |
| Which account can perform the action? | The signed-in tool account, its grants and its access to the target resource. |
| May this action run now? | The guard list runs first. The approval pipeline applies the owner's rules and action choices. When confirmation is required, only an eligible owner answer counts. |

For example, the owner may use account A to chat with the bot and account B to edit a work
document. The approval must identify B as the account that would make the edit. A click from A
cannot give B access to a document. Signing in to B cannot make B the owner of the bot.

## Stage 1. Make the Feishu bot optional

Keep the bot step in first run and offer **Skip**. The pet is the only local chat entry.
Turning it off leaves tasks running. The owner can reopen it from desktop settings.
The main window keeps its task details and existing approval controls.

Bind the bot to a running Herd without restarting it. Keep the same task sessions, queued work
and open cards on success, cancellation or failure. Only messages and eligible cards created
after successful binding go to Feishu. An earlier task can send a new report. A delayed old
message or an edit to an old card stays local.

Keep bot setup in **Settings** and Feishu tools in **App connections**. Show their states
separately. If an unconfigured `lark-cli` needs the bot's app credentials, explain the prerequisite.
The owner still signs in to grant access to documents, calendars or other tools.

Keep current approval rules. The pet can answer ordinary requests. A request requiring a
channel approval cannot be allowed locally. Without a bot, the owner can deny or skip it.
An exact approval without a capable channel closes without dispatch. Binding later gives
old cards no new authority. See [ADR 0127](../adr/0127-the-app-is-agentherds-own-channel.md).

## Stage 2. Let the owner confirm sensitive actions on the desktop

Design and review this separately before enabling any new approval source. The goal is to
let the pet and task details handle the same eligible approvals as the bot, even without Feishu.

- Use a private confirmation path between a trusted desktop window, Electron main and the Host.
  A general local API call, an agent, a chat reply or a bulk action cannot grant a sensitive
  confirmation. Keep ordinary approvals working during the transition.
- Show the requesting task, action, target, relevant parameters and acting account when one
  is used. Bind the decision to that request and account session. Give it an expiry and accept
  it once. Recheck the source, current policy and operation before dispatch.
- Accept the first valid decision across eligible entries and close the other copies. Reject
  expired, duplicate or changed requests. If verification fails, leave the action unexecuted
  and tell the owner. Record the source and outcome using the existing redaction rules.
- Test concurrent answers, replay, changed parameters and attempts to approve through the
  general API. Review the risk of desktop automation separately. A private connection alone
  cannot prove a human clicked. System authentication can be evaluated for higher-risk actions.

The [Mi Home experiment](../adr/0124-mijia-writes-require-exact-owner-confirmation.md) is a
reference for the private path. Production Mi Home writes remain disabled.

## Stage 3. Authorize tools independently of chat

Let the owner connect a supported tool account without first binding a chat bot. For Feishu,
provide a way to configure the tool's app credentials independently. Keep existing grants
and the owner's [per-action choices](../adr/0114-the-owner-sets-each-connection-action.md).
Changing a bot binding must never silently switch the tool account.

Show the acting account and organization in App connections and on the approval card. Use
the provider's stable identity and the account session for checks. Display names can coincide.
If the account changes, signs out or loses a required grant, invalidate pending approvals for
that account. Never reuse a decision for another account. Require fresh authorization where
needed and a new confirmation for the revised action.

Verify with two accounts. Bind chat as A, connect tools as B and request an edit. The card
must show B. Switch accounts before accepting and verify that neither account performs the
old edit. Sign out of the tools and verify that chat still works.
