# Contributing to AgentHerd

## Language

If you speak Chinese, write issues and pull requests in Chinese, also when an AI writes them for
you. Otherwise write in English. Pull request titles and commit messages are always in English.

## Issues

One issue covers one change: one feature or one bug. For several, open an issue for each and link
them. We close an issue that mixes changes and ask you to split it.

## New features (`feat`)

1. Open a [Feature Issue](https://github.com/zszz3/AgentHerd/issues/new?template=feature.yml)
   first. Describe the problem, a concrete use case and the behavior you expect. If an issue
   already covers the feature, use that discussion instead of opening a duplicate.
2. **Wait for a maintainer or project collaborator to explicitly approve the proposal in
   the issue before you start development or open a pull request.** Filing the issue alone
   is not approval.
3. Link the approved issue in the PR's **Related** section with `Closes #N` or `Refs #N`.

We may close a feature PR if development began before approval. Discussing the idea first
helps you avoid spending time on a feature that does not fit the [project goals](docs/spec/01-product.md).

## Other changes

Bug fixes (`fix`), documentation (`docs`) and other changes that do not add a feature do
not need prior approval or an issue. Link a related issue if there is one. Otherwise, write
`None` in **Related**. Report security problems through a
[private advisory](https://github.com/zszz3/AgentHerd/security/advisories/new), not a public issue.

## Evidence in the pull request

Tick every change type your PR touches and attach the evidence for each one:

- **Frontend look** (layout, style, text): before and after screenshots.
- **Motion** (animation, drag, transition, interaction flow): a screen recording.
- **AI backend** (prompts, model calls, Herder, context, tools, agent connection): a run with a
  real key. Name the service and model, what you tried and what happened. A mock does not count.
- **Other backend** (storage, channels, sync): the tests you ran.
- **Only docs, tests, CI or build**: the checks you ran.

Hide private data and never show a key. If you cannot provide some evidence, say so and why. It
must be added before the merge.

## All changes

Follow the [project guidelines](AGENTS.md) and use the
[pull request template](.github/pull_request_template.md). Keep each PR to one logical change
and describe the checks you ran.
