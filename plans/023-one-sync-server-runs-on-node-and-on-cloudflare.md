# Plan 023: One sync server runs on Node and on Cloudflare, and keeps messages for devices that are off

> **Executor instructions:** Follow this plan step by step. Run every **Verify** command and
> compare with the expected result. If a STOP condition happens, stop and report. Do not
> improvise. When done, set the state of this plan in `plans/README.md`.

> **Drift check (run first):** `git diff --stat dfc4aea..HEAD -- pnpm-workspace.yaml packages/herder/src/model-fetch.ts .github/workflows`.
> If files changed in a way that makes "Current state" wrong, STOP.

## Status

- Milestone: M3 (a Herder on every device; master document
  [2026-12-18-one-herder-many-devices-design.md](../docs/design/2026-12-18-one-herder-many-devices-design.md),
  step P1-a, decisions D5, D18)
- Size: M
- Risk: MEDIUM (a program that listens on the internet; nothing in the app uses it yet)
- Depends on: [ADR 0131](../docs/adr/0131-the-owner-chooses-the-sync-server.md) accepted; a Feature
  Issue (AGENTS.md rule 9)
- Planned at: `dfc4aea`, 2026-12-22

## Why this matters

Devices share tasks and memory through a server that keeps messages for a device that is off and cannot
read them. The owner runs it on their own machine or in their own Cloudflare account. This plan builds
that server. Plan 024 connects the app to it.

## Current state

- There is no server and no package for one. `ws@8.22.1` is in the lockfile; no package of ours
  depends on it directly.
- **Spike, 2026-12-22 (in a scratch folder, not kept).** One core of 43 lines ran on Node 26.7
  (`node:sqlite`, `ws` 8) and on miniflare 4.20260730 (workerd) with equal results for four things: a
  stranger refused, messages kept over a restart, a repeated id stored once, a device going on after
  its last receipt. Nothing was deployed to Cloudflare. The seam that worked:

  ```ts
  interface Sql { exec(sql: string, ...args: (string | number | null)[]): Record<string, unknown>[] }
  interface Peer { send(text: string): void; close(code: number, why: string): void; get(): PeerState; set(s: PeerState): void }
  // Node:       exec: (q, ...a) => db.prepare(q).all(...a)
  // Cloudflare: exec: (q, ...a) => ctx.storage.sql.exec(q, ...a).toArray()
  //             ctx.acceptWebSocket(ws); peers = ctx.getWebSockets(); state = ws.serializeAttachment()
  ```

  - A connection's state must live in the socket's attachment on Cloudflare: the object leaves memory
    between messages.
  - Ed25519 checks use `crypto.subtle`, which both have.
  - miniflare 5 takes other options than its README says. Pin miniflare 4.
- **Limits of Cloudflare's free plan** (pricing and limits pages, read 2026-12-22): 100,000 requests a
  day, with 20 incoming WebSocket messages counted as one; 100,000 written rows a day; 5 GB in all; a
  row of at most 8 MB; SQLite-backed objects only.
- **A certificate without a domain:** LendHand (MIT, same maintainer) makes a self-signed certificate
  without `openssl` in `phone/lib/cert.js` and puts its fingerprint in the pairing code.

## Protocol (decided here; change only with the maintainer)

Text frames of JSON over one WebSocket at `/v1/herds/<herd id>`.

| Frame | From | Meaning |
| --- | --- | --- |
| `challenge {nonce, server}` | server | First frame. The nonce is the server's, new per connection. |
| `hello {device, sig, after}` | device | Ed25519 signature over protocol name, herd id, server address and nonce. `after` is the last number it has. |
| `create {device, key, password, sig}` | device | Instead of `hello`, for a herd that does not exist: needs the server's password (first built as a random access code; ADR 0132). |
| `ready {last}` | server | Signed in; what came after `after` follows. |
| `send {id, to?, body}` | device | `to` is one device; without it, every other device. |
| `stored {id, seq}` | server | Kept. The same `id` again answers with the same `seq`. |
| `message {seq, id, from, body}` | server | In order of `seq`. |
| `ack {seq}` | device | It has everything up to `seq`. |
| `add {device, key, pairing}`, `revoke {device, password}` | device | Only from a signed-in device. `add` uses up a pairing that the device opened. `revoke` needs no password for the device itself. All connected devices hear `added` and `revoked`. |
| `pair-open {pairing, password}`, `pair {pairing, body}` | device; a new device | Plan 024: a slot that a signed-in device opens, 10 minutes, one use, body up to 4 KB. |
| `pair-close {pairing}`, `pair-more {pairing, body}` | either side | Added while building: the owner ends a pairing; the second and third message of it (ADR 0132). When the new device's connection ends before `add`, the opener gets `refused {id: pairing, why: "pairing-over"}`. |
| `here {device, on, seen}` | server | Added: a device came or went. `ready` lists them all. |
| `ping`, `pong` | device, server | Added: finds a dead connection; answered without waking the Cloudflare object. |

- `body` is opaque to the server, at most 256 KB.
- A message is deleted when every device it is for has acknowledged it, or after 30 days. When `after`
  is older than what is left, `ready` carries `gap: true`, and the device asks the others for the
  current state (plan 024).
- Limits per herd: 16 devices, 200 MB kept, 30 `send` a second. Over a limit the server answers
  `refused {id, why}`; it never drops silently.

## Scope

**In scope:** `packages/sync-server` (core, Node host, Cloudflare host), its tests on both, a way to
deploy each, spec 02 and 06, baseline 0.4.0.

**Out of scope:** the app's client, pairing screens and encryption (plan 024); tasks and memory; push
notifications; object storage; a public server.

## Commands you will need

```bash
pnpm install
pnpm check
pnpm vitest run packages/sync-server
```

## Steps

### Step 1: The package and the core

- `packages/sync-server/src/core.ts` (`SyncCore`, `Sql`, `Peer`), `protocol.ts` (frames, parsed with a
  schema; an unknown or bad frame closes the connection with 1008). No import from `node:` or
  `cloudflare:`; add a test that checks the imports.
- Times come from a `now()` passed in, so tests can pass 30 days.

**Verify:** `pnpm check` → passes; the import test passes.

### Step 2: The Node host, and one scenario file for both hosts

- `src/node.ts`: `node:http` or `node:https` with `ws`; one SQLite file per herd under `--data`, mode
  600 in a folder with mode 700.
- `test/scenario.ts` runs against an address and is used by both hosts: a stranger is refused; a wrong
  access code is refused; a repeated `id` is stored once; messages sent while a device is off arrive
  after a server restart, in order; a message for one device reaches only it; after `ack` a device goes
  on where it was; a revoked device is refused and its open connection closed; an old signature with a
  new nonce is refused; each limit answers `refused`; after 30 days `gap: true`.

**Verify:** `pnpm vitest run packages/sync-server` → the scenario passes on Node.

### Step 3: The Cloudflare host

- `src/cloudflare.ts`: a Worker that passes `/v1/herds/<id>` to the Durable Object of that id
  (`idFromName`), with hibernating WebSockets and an alarm for the 30-day cleanup.
- `wrangler.jsonc` with `new_sqlite_classes`; the access code is a secret.
- The same scenario through miniflare 4 as a dev dependency. `workerd` has an install script: add it to
  `allowBuilds` in `pnpm-workspace.yaml`.

**Verify:** the scenario passes on both hosts, on macOS and Windows CI.

### Step 4: Running it

- **Own server:** a single-file build and a Dockerfile. First start makes the access code and, without
  `--cert` and `--key`, a self-signed certificate (move LendHand's `cert.js` here with its tests), then
  prints one address: `https://203.0.113.7:8787/#cert=<sha256>`. Later starts print the same one.
- **Cloudflare:** a script that runs `wrangler deploy`, sets the access code and prints the address.
- `packages/sync-server/README.md` for both, written for an owner who is not a developer.

**Verify:** by hand: the Docker image on the maintainer's server and a deploy to a free Cloudflare
account; the scenario runs against both addresses. Write in `plans/README.md` how long a message takes
from mainland China to each, with and without a proxy.

### Step 5: Docs

- Spec 02 §3 (package), spec 06 §1 (a new boundary: device ↔ sync server), baseline 0.4.0 with the new
  text of default 1, spec 01's non-goals, glossary (**Sync server**, **Paired device**), the master
  document's progress log.

**Verify:** `pnpm check` → passes.

## Test plan

- `packages/sync-server/test`: the scenario on both hosts, frame parsing, the import check.
- No E2E row in `docs/spec/07-delivery.md` yet: the owner sees nothing until plan 024.

## Done criteria

- [ ] The same scenario passes on Node and on Cloudflare's local runtime in CI.
- [ ] Both have run for real once, and the times are written down.
- [ ] The server's log has no message body, access code or key.
- [ ] Specs, baseline, glossary and `plans/README.md` updated.

## STOP conditions

- The core needs an `if` for one of the hosts.
- The free plan cannot hold a day of two devices (count written rows in the scenario: more than 8 per
  message with two devices).
- A check fails twice after a fix attempt.

## Maintenance notes

- A change of the protocol raises the number in its path (`/v2`). Owners update their servers late, so
  the app has to say which side is too old.
- The server must stay unable to read content. Do not add a frame with plain names or titles.
