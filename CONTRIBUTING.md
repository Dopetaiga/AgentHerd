# Contributing to AgentHerd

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

For all changes, follow the [project guidelines](AGENTS.md) and use the
[pull request template](.github/pull_request_template.md). Keep each PR to one logical change
and describe the checks you ran.
