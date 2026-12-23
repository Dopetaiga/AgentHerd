# CLAUDE.md

Short mirror of [AGENTS.md](AGENTS.md). AGENTS.md wins if they differ.

Policy-Sync: 2026-12-23.2

Non-negotiable:

- Fail toward the human: errors give `escalate`, never `allow`.
- Guard list runs first and can only escalate. Owner-only channel actions.
- No secrets in logs, db, cards, prompts, fixtures.
- Agent configs change only through explicit export with backup; own block only; never widen a rule.
- Do not copy code from PI-Desktop or OpenBot.
- `packages/protocol` changes update spec, ACP client, exporters, channels and tests together.
- Branch → push → open a PR. Never commit to `main` directly. No `reset --hard`, force push, `--no-verify`.
- For `feat`, open a Feature Issue with the problem, use case and expected behavior. Wait for
  a maintainer or project collaborator to explicitly approve it in the issue before development
  or a PR. Link the approved issue with `Closes #N` or `Refs #N`.

Defaults:

- Read `docs/spec/00-baseline.md`, the relevant spec pages and ADRs, any related design in
  `docs/design/` and plan in `plans/`, then the glossary.
- Same commit: behavior → spec; boundary → ADR; visible behavior → E2E scenario; README → README.zh-CN.
- TypeScript strict, ESM, Node 22+, files: `pnpm check` warns > 3500 lines, fails > 5000, core without Electron.
- English everywhere in the repo, except the bilingual templates in `.github/`; reply in the maintainer's language.
- Conventional Commits with a "why" body. Do not claim unrun checks passed.
- Issues use the `bug.yml` / `feature.yml` forms, one change per issue; security goes to a private advisory.
- Issues and PR bodies: in Chinese when the person you work for speaks Chinese, otherwise in English.
- `fix`, `docs` and other changes that add no feature need no prior approval or issue.
- PR title: English `type(scope): what the owner sees`. PR body: keep every section of
  `.github/pull_request_template.md` (`无 / None` when not applicable); Verification lists only checks that ran.
- PR evidence by change type: frontend look → before and after screenshots; motion → screen recording;
  AI backend → a run with a real key (a mock does not count, never show the key); other backend → tests.
