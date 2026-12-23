# Plan 024: Two computers pair and exchange encrypted messages through the owner's sync server

> **Executor instructions:** Follow this plan step by step. Run every **Verify** command and
> compare with the expected result. If a STOP condition happens, stop and report. Do not
> improvise. When done, set the state of this plan in `plans/README.md`.

> **Drift check (run first):** `git diff --stat dfc4aea..HEAD -- packages/host/src/config.ts packages/host/src/host.ts packages/host/src/api.ts packages/herder/src/model-fetch.ts packages/core/src/store-schema.ts`.
> If files changed in a way that makes "Current state" wrong, STOP.

## Status

- Milestone: M3 (a Herder on every device; master document
  [2026-12-18-one-herder-many-devices-design.md](../docs/design/2026-12-18-one-herder-many-devices-design.md),
  step P1-a, decisions D6, D7, D18)
- Size: L
- Risk: HIGH (keys and trust between devices)
- Depends on: plan 023; the maintainer's yes to §Keys (Q9 in the master document); a Feature Issue
- Planned at: `dfc4aea`, 2026-12-22

## Why this matters

After this plan the owner opens 设置 → 设备互联, enters the address of their server, adds a second
computer with a link and sees it as online. Messages between the two are encrypted and arrive after
either was off. Shared tasks (P1-c) and memory (P1-e) are sent over this.

## Current state

- Secrets are in `<home>/secrets.json` through `secretFile(home)` (`packages/host/src/config.ts:127`);
  settings are in `config.json` (`CliConfig`, same file). Neither knows devices.
- Requests follow the system proxy through undici's `EnvHttpProxyAgent`
  (`packages/herder/src/model-fetch.ts`). Node's own `WebSocket` does not.
- `crypto.subtle` in Electron 44.7 (Node 24.21) and Node 26.7 has Ed25519, X25519, HKDF and AES-GCM
  (checked 2026-12-22). No crypto dependency is needed.
- A computer cannot scan a QR code from another computer, so D7 needs a link that can be copied.

## Keys (proposed; the maintainer confirms before Step 2)

Built 2026-12-23 with these changes; [ADR 0132](../docs/adr/0132-devices-pair-by-link-and-compared-digits.md),
accepted the same day, is the text that counts:

- The new device commits to a random number before it sees the other side's, so that nobody can try
  keys until the six digits agree. Pairing has three messages instead of one.
- Making a link and removing a device need the server's password; removing needs the connection.
- The pages are on the 牧场 (「添加设备」, 「设备」), not in 设置.
- After a wake-up the connection is back within about a minute, not at once.
- Not built yet: 「换服务器」, and a guide for Cloudflare.

- **Device key:** an Ed25519 pair per device. It signs in to the server and signs every message. The
  device id is the hash of its public key.
- **Herd key:** 32 random bytes made by the first device, with a version number. Every device has it.
  Messages are encrypted with AES-256-GCM under a key derived from it, with a new random nonce each.
- **A message** carries, outside the encryption, only version, herd, id, sender and receiver. These are
  bound to the ciphertext and signed. A receiver accepts it only from a device on its own list, with a
  good signature, once per id.
- **The device list** is kept by each device, not asked from the server: a server that adds a device by
  itself gains nothing.
- **Pairing:**
  1. The first computer makes a link with the server's address, the herd id, a one-time secret and a
     one-time X25519 public key. It is good for 10 minutes and one use.
  2. The second one is given the link. It answers through the server's pairing slot, encrypted with the
     link's secret: its public keys and its name.
  3. Both show the same 6-digit code, made from both sides' keys. The owner compares and confirms on
     the first computer.
  4. The first computer adds the new device at the server and sends it the herd key and the device list,
     sealed to its X25519 key.
- **Revoking:** a remaining device revokes at the server, makes the next herd key and sends it sealed to
  each other device. The revoked one keeps what it already had. Two revokes at once both count; the key
  with the higher version wins, then the lower sender id.
  **The other devices notice nothing** (maintainer, 2026-12-23): they stay connected, do not pair again
  and the owner does nothing. Only the removed device is cut off.
- Keys are in `secrets.json` and never in herd.db, a log, a card or a prompt.

## Scope

**In scope:** `packages/devices` (keys, envelope, pairing, connection, outgoing queue), the host and its
API, 设置 → 设备互联, specs 02, 05, 06 and 07.

**Out of scope:** tasks, memory, project ids, ringing (P1-b to P1-e); the phone; a QR code; object
storage.

## Commands you will need

```bash
pnpm install
pnpm check
pnpm vitest run packages/devices packages/host/test
pnpm test
```

## Steps

### Step 1: The connection

- `Transport` in `packages/devices/src/transport.ts`: `connect`, `send`, `onMessage`, `ack`, `close`.
  `SyncServerTransport` is the only one.
- undici's `WebSocket` with the proxy agent of `model-fetch.ts` (move the agent to a place both can
  use). An address with `#cert=` accepts only a certificate with that fingerprint, checked before the
  first frame. `http:` addresses are refused except on this computer.
- Reconnect after 1 s, doubling to 60 s, and at once after the computer wakes.

**Verify:** against plan 023's Node host: a wrong fingerprint is refused before anything is sent; the
connection goes through a test proxy; after the server restarts, nothing is lost or doubled.

### Step 2: Envelope and pairing

- As in §Keys, as pure functions with fixed test vectors, then the pairing over two connections.

**Verify:** tests for: a changed byte in any field; a message for another herd; a replayed message; a
sender not on the list; a link used twice, too late, or with another code on the two sides; the owner
saying no; a device added only at the server.

### Step 3: Never lose a message

- Schema 24: `device_out(id TEXT PRIMARY KEY, receiver TEXT, kind TEXT, body TEXT, at TEXT)`. A message is
  written there in the transaction of the change it tells about, and removed when the server has stored
  it.
- The last number received is saved with what the message changed, then acknowledged. A message that
  cannot be read is audited and acknowledged, so it does not block the rest.
- `gap: true` and a new device: ask the others with `state-wanted`. In this plan the answer is only the
  device's name, system and version.

**Verify:** kill the process between each two of write, send, stored, receive, save and acknowledge: the
other side ends with each message once.

### Step 4: Host and settings page

- Host API: `devices()`, `setSyncServer(address, code)`, `startPairing()`, `joinPairing(link)`,
  `confirmPairing(ok)`, `removeDevice(id)`, `leaveHerd()`, and a `devices` event. None of them can be
  called from another device.
- 设置 → 设备互联: choose 「自己的服务器」 or 「Cloudflare」 (each with a short guide; both end in an
  address and an access code) → 「添加设备」 with a link to copy → the 6-digit code on both → the list with
  name, online or last seen, and 「移除」.
- 「换服务器」: the new address goes to every device through the old server. A device that was off gets it
  there later, so the page says to keep the old server until all have moved.

**Verify:** `pnpm vitest run packages/host/test` → all pass; screenshots of each state in the pull
request.

### Step 5: E2E and a real run

- E2E-DEVICES-PAIR: two hosts with their own homes and a sync server: pair, see each other online, stop
  one, send, start it, the message is there; remove it, it can no longer read.
- By hand: two computers through the maintainer's server, then through Cloudflare.

**Verify:** `pnpm test` → all pass; the run is written in `plans/README.md`.

### Step 6: Docs

- Spec 02 (package, storage), 05 (devices are not channels), 06 (boundary, keys, revoking), 07 (E2E),
  glossary, both READMEs, the master document's progress log.

**Verify:** `pnpm check` → passes.

## Test plan

- `packages/devices/test`: vectors, pairing, queue, connection. `packages/host/test`: API and E2E.

## Done criteria

- [ ] Two computers pair with a link and a compared code, on both kinds of server.
- [ ] A message sent while the other computer was off arrives once.
- [ ] A removed device cannot sign in or read new messages.
- [ ] The server's stored data has no plain text beyond ids, sizes and times (a test reads its file).
- [ ] Someone other than the author has reviewed §Keys and its code.
- [ ] Specs, READMEs and `plans/README.md` updated.

## STOP conditions

- The maintainer has not confirmed §Keys.
- undici cannot check the fingerprint before the first frame, or cannot use the proxy for a WebSocket.
- Something needs the server to read content.
- A check fails twice after a fix attempt.

## Maintenance notes

- An owner who loses every device loses the herd: nothing on the server can bring it back. Say so on
  the page.
- P2-a adds the phone, with the same link as a QR code.
