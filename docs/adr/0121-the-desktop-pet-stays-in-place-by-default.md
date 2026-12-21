# ADR 0121: The desktop pet stays in place by default

- Status: Accepted
- Date: 2026-12-13
- Related: [ADR 0109](0109-the-pet-plays-and-strolls.md), [spec 08](../spec/08-herder-interaction.md#desktop-pet-play-and-strolls)

## Context

The pet can be idle while the owner works in another window. Each stroll saves a new
position, so the pet can gradually cover the owner's work.

## Decision

Change only the default in item 4 of ADR 0109. The Host defaults `pet.roam` to `false`.
The desktop waits for `true` before starting a stroll. Dragging and in-place moves still work.

## Alternatives

Shorter strolls would still move the window. Removing the switch would take away the choice.

## Consequences

Existing settings are not rewritten. Older versions could save `true` along with other pet
settings. Those installations keep roaming until the owner turns off 「自由走动」.
