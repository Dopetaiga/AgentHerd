# Open questions

Each question names the spec or plan that depends on it. Close a question by writing the
answer and the evidence (link, command output, date) and, if it changes a decision, an ADR.

| ID | Question | Blocks | Status |
| --- | --- | --- | --- |
| Q01 | Do `codex-acp` (2.5.0) and `claude-agent-acp` (0.107.2, ADR 0069) work with `@agentclientprotocol/sdk` 2.x: permission options offered, `session/load`, cancel? | M4 Claude Code / Codex profiles | Open |
| Q02 | Which other agent CLIs have a working ACP mode today (Gemini CLI, OpenCode, Qwen Code, Goose, Kimi), and the exact command for each | M4 built-in profiles | Partly answered 2026-12-07 for Qwen Code (0.29.5, Windows 11, one machine and one model): the command is `qwen --acp --approval-mode default`. It starts, works in the `cwd` of `session/new`, sends `session/request_permission` with the session id of the client and the command in `rawInput`, starts the stdio MCP server passed at `session/new`, loads a session that had a turn and honours `session/cancel`. Two findings shape its built-in profile. A mode set with `session/set_mode` is reported only by Qwen Code's own notice (`qwen/notify/session/mode-update`), never by ACP's `current_mode_update`, so a profile with `mode` fails at every start. In Qwen Code's own `auto` mode a shell write into the workspace ran with no request. `default` asked for every command tried, except read-only git commands and `echo` without a redirect; reads inside the workspace did not ask. `qwen --acp --approval-mode default` started every session in `default`, so the profile takes the mode from that argument and has no `mode` ([ADR 0125](../adr/0125-qwen-code-the-owners-own-install.md), proposed); the mode is not read back at run time. Checked again 2026-12-09 through AgentHerd's own host with the built-in profile. Evidence and limits: [qualification record](../../openspec/changes/support-qwen-code-acp/evidence/qualification.md). Gemini CLI, OpenCode, Goose and Kimi remain open |
| Q03 | How does each agent ask the user a question over ACP: a permission request, a message that ends the turn, or something else? | M2 (`answer`) | Partly answered for ZCode (Windows desktop backend, bridge 0.88.0, 0.95.1 and 0.97.0): permission requests arrived as ACP `session/request_permission` following a `tool_call` update, with arguments in `rawInput` and one-time options. In `build`, sampled writes, gated shell commands and `WebFetch` asked; `ls`, `echo` and built-in `Read` (inside and outside the workspace) did not ask. The 0.95.1 pipe-to-shell probe recorded no shell call; 0.97.0 recorded a `Bash` permission request, not a decision, execution or side-effect outcome. Evidence and limits: [qualification record](../../openspec/changes/support-zcode-acp/evidence/qualification.md) and [ADR 0112](../adr/0112-zcode-the-owners-own-account-behind-zcode-acp.md). General clarification behavior and other agents remain open |
| Q04 | Claude Code permission rule syntax and precedence in `settings.json` (`allow` / `deny` / `ask`, `Bash(prefix:*)`, path rules); can a separate file hold AgentHerd's entries? | M3 exporter-claude-code | Answered for Claude Code 2.1.317 on Windows 11 x64; see [Q04 evidence](#q04-claude-code-permissions) |
| Q05 | Codex: approval policy, sandbox modes and command rule files (execpolicy) in the current version; what can be expressed per command and per directory? | M3 exporter-codex | Answered for Codex 0.179.0 on Windows 11 x64; see [Q05 evidence](#q05-codex-rule-export-boundary) |
| Q06 | Gemini CLI and OpenCode permission config formats and where they are read from | M3 exporters | Open |
| Q07 | Does `dsh acp` send `session/request_permission` for tool calls under its default approval settings, and which profile/settings make it ask? | M2 | Closed 2026-11-04: only for sandbox escalations; with `DSH_PERMISSION_MODE=read-only` every write asks. See [03-agents.md](03-agents.md#dsh-approvals) |
| Q08 | SQLite driver inside an Electron `utilityProcess`: `node:sqlite` or `better-sqlite3`? | M1 | Partly answered 2026-11-04: the CLI and tests use `node:sqlite` (`DatabaseSync`, Node 22.13+, no flag). Check inside Electron `utilityProcess` in M2 |
| Q09 | Pi packages to depend on (`@earendil-works/pi-agent-core`, the AI provider package) and their stability policy | M3 | Closed 2026-11-04: [ADR 0020](../adr/0020-fork-pi-agent-loop-track-upstream.md) — loop forked into `packages/herder-loop` and synced with upstream; `pi-ai` pinned behind `ModelClient` |
| Q10 | Idle detection for presence | — | Closed 2026-11-04: presence removed (ADR 0012) |
| Q11 | Windows support: named pipe for the local API, agent config paths | after v1 | Deferred: macOS only (ADR 0013) |
| Q12 | `pmset -a disablesleep 1` on current macOS / Apple Silicon: does it keep the system awake with the lid closed on battery and on power? Best way to ask for admin rights from Electron (`osascript ... with administrator privileges` or a helper)? | M2 keep-awake | Open |
| Q13 | Feishu: does an in-place card update (`im.v1.message.patch`) make a sound or badge on the phone? How does a pinned bot message show in a direct chat, and does pinning add a system message? Can a bot open topics in a direct chat? | M2 board, relay | Open (prototype sent, pinned and updated a board on 2026-11-04) |
| Q14 | Which agents accept `mcpServers` (stdio or http) in ACP `session/new`, so `herd_report` can be offered? DSH reports `mcp http` | M2 reports | Closed 2026-11-07: ACP makes stdio MCP mandatory, so every agent gets the stdio `agentherd` server (ADR 0041); `pi-acp` bridges it into Pi through `extension/mcp.ts` (ADR 0060) |
| Q15 | Several Herders: how are they split (by project, by Feishu chat, by persona), and what does each keep apart (history, projects, model, rules)? Discussed 2026-11-04; one option was one Herder per Feishu group bound to projects, plus a default Herder in the direct chat | after M2 | Deferred: the owner finds it too complex for now. One Herder in the host; the desktop app lists Herders as a list so more can be added later |

## Q04: Claude Code permissions

**Claude Code 2.1.317 on Windows 11 x64, 2026-12-20.** A separate JSON file can
supply rules for a session launched with `--settings <file>`. When we omitted
`--settings` in the test below, the CLI did not load the project's `sidecar.json`.
An exporter for terminal sessions cannot rely on that file alone.

The [settings precedence](https://code.claude.com/docs/en/settings#settings-precedence)
for scalar keys is managed, command line, project-local `.claude/settings.local.json`,
shared `.claude/settings.json`, then user `~/.claude/settings.json`. Permission lists
merge across scopes, subject to managed policy and [project trust](https://code.claude.com/docs/en/permissions#project-allow-rules-and-workspace-trust).
Matching rules are evaluated in the order `deny`, `ask`, `allow`.
For [Bash rules](https://code.claude.com/docs/en/permissions#bash), a trailing `:*`
works like a trailing space and `*`. An interior colon is literal.
The [path rules](https://code.claude.com/docs/en/permissions#read-and-edit)
for `Read` and `Edit` use `//` for an absolute path, `~/` for the home directory,
`/` for the settings source and `./` for the working directory.

We ran the CLI in a temporary project with an isolated home and `CLAUDE_CONFIG_DIR`.
We set `CLAUDE_CODE_GIT_BASH_PATH` to Git's `bin\bash.exe` and put Git and Node on
the temporary `PATH`. We pointed `ANTHROPIC_BASE_URL` at a stub on `127.0.0.1`.
It returned one tool call, received the tool result and ended the turn.
The client used a placeholder credential.
No real account or external model was involved.

```sh
claude --bare -p "Use the test tool once." --model claude-sonnet-4-5 \
  --permission-mode manual --permission-prompts none --strict-mcp-config \
  --no-session-persistence --tools Bash --output-format json
```

For example, the sidecar contained `{"permissions":{"deny":["Bash(printf:*)"]}}`.
We varied the permission lists and checked the tool result. With prompts disabled,
an action that needed approval returned a different error from a direct rule denial.

| Tool input | Settings | Observed result |
| --- | --- | --- |
| `printf AH_PROBE` | No rule, or the sidecar present without `--settings` | Printed `AH_PROBE` |
| `printf AH_PROBE` | `--settings sidecar.json`, or the same deny rule in user `settings.json` | Denied by rule |
| `printf AH_PROBE` | Deny `Bash(printf *)`, then try `Bash(print:*)` instead | First denied, second printed `AH_PROBE` |
| `printf %s AH_PROBE` | Deny `Bash(printf:* AH_PROBE)`, then try `Bash(printf * AH_PROBE)` | First printed `AH_PROBE`, second denied |
| `printf AH_PROBE` | Allow `Bash(printf AH_PROBE)` and ask `Bash(printf *)`, then add deny `Bash(printf:*)` | First needed approval, then denied by rule |
| `node -p 42` | No rule, then allow `Bash(node -p:*)` | First needed approval, then printed `42` |
| `marker.txt` with `--tools Read` | No rule, then deny `Read(./marker.txt)` | First read the marker, then denied by rule |

## Q05: Codex rule export boundary

**Codex 0.179.0 on Windows 11 x64, 2026-12-20.** A command rule matches an
ordered prefix of argument tokens. It can match a literal path argument.
It cannot require a working directory. A trusted project selects a configuration
layer, which does not bind each command to that directory.

[Approval policy](https://developers.openai.com/codex/config-reference/) controls
when Codex asks for approval (`on-request`, `never` or granular settings).
[Sandbox mode](https://learn.chatgpt.com/docs/agent-approvals-security#sandbox-and-approvals)
sets the execution boundary (`read-only`, `workspace-write` or `danger-full-access`).
Writable roots apply to filesystem access separately from command matching.
When the effective decision is `allow`, [Codex can skip the sandbox](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/core/src/exec_policy.rs#L495-L509)
if every parsed command segment has an explicit matching allow rule.
Under [ADR 0016](../adr/0016-one-rule-source-exported-to-agents.md), narrow or skip
any translation that would grant extra arguments, directories or sandbox access.

### Command matching

We saved this [prefix rule](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/execpolicy/README.md)
in a temporary `probe.rules` and ran `codex execpolicy check --rules probe.rules -- printf AH_PROBE`.

```starlark
prefix_rule(pattern = ["printf", "AH_PROBE"], decision = "prompt")
```

- The decision was `prompt`, including with an extra argument. `printf OTHER` returned no matches.
- Adding a matching `forbidden` rule changed the result to `forbidden`. The strictest decision wins.
- Adding `cwd = "."` to the rule failed with exit code 1. The parser rejected the extra parameter.

### Rule discovery

We used an isolated home, a temporary Git project and a loopback provider with no
service. The temporary `$CODEX_HOME/config.toml` selected `approval_policy = "on-request"`
and `sandbox_mode = "read-only"`. For each case we started a fresh
`codex app-server --listen stdio://`, sent `initialize` and `initialized`, then
`thread/start` with `ephemeral: true` and the project as `cwd`. The reported policy
was `on-request`, with a `readOnly` sandbox and `networkAccess: false`.

The checker takes an explicit file. To test [automatic discovery](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/core/src/exec_policy.rs#L749-L808),
we added `match = [["printf", "AH_PROBE"]]` to the rule in
`$CODEX_HOME/rules/probe.rules`. It produced no warning. Changing `match` to
`not_match` made the example contradict the rule. The server reported a
`configWarning` naming the file and said custom rules were not applied.

| Location of the contradictory example | Observation |
| --- | --- |
| `$CODEX_HOME/probe.rules` outside `rules/` | No rule parse warning |
| `.codex/rules/probe.rules` in an untrusted project | Warning that project exec policies were disabled |
| Same project file after setting project `trust_level = "trusted"` | Parse warning naming the project rule file |

The server checks stopped before a turn. The checker evaluated rules without
executing commands. A separate Windows sandbox probe failed before command startup
with `CreateProcessAsUserW failed: 2`. OS enforcement remains unverified.
