# ADR 0131: The owner chooses the sync server; one small program runs on a server or on Cloudflare

- Status: Accepted (by the maintainer, 2026-12-22)
- Date: 2026-12-22
- Related: [A Herder on every device](../design/2026-12-18-one-herder-many-devices-design.md) (D5–D7,
  D18), [0130](0130-each-device-has-its-own-herder.md),
  [plan 023](../../plans/023-one-sync-server-runs-on-node-and-on-cloudflare.md),
  [plan 024](../../plans/024-two-computers-pair-and-exchange-encrypted-messages.md)

## Context

Devices share tasks and memory through a sync server (ADR 0130). It must keep messages for a device
that is off, and it must not be able to read them. The maintainer wants the owner to choose the server
in the settings, and the first version to offer two: the owner's own server and Cloudflare
(2026-12-22).

- An owner in mainland China often has a server with an IP address and no registered domain name.
- Many owners have no server at all. Cloudflare's free plan has Durable Objects with SQLite storage:
  100,000 requests and 100,000 written rows a day, 5 GB in all, and no charge while a WebSocket is
  idle (its pricing and limits pages, read 2026-12-22).
- `node:sqlite` and a Durable Object's `sql.exec` are both synchronous SQLite, so one core can use
  either. A spike ran the same 43-line core on Node and on Cloudflare's local runtime (miniflare 4,
  workerd) with the same results: a stranger refused, messages kept over a restart, a repeated
  message stored once, a device going on after its last receipt.

## Decision

1. **One program, `packages/sync-server`**, with a core that imports nothing from Node or Cloudflare,
   and two thin hosts: a Node process and a Cloudflare Worker with one Durable Object per herd.
2. **The app knows one thing about the server: its address.** Both hosts speak the same protocol, so
   the settings only help the owner get an address. A kind of server that works differently, such as
   object storage, would be a second transport behind the same interface.
3. **The server only does this:** knows a herd's devices by their public keys, passes messages on, and
   keeps them until every device they are for has them, for 30 days at most. A device that was off
   longer asks the others for the current state.
4. **Making a herd needs the server's access code**, so a server on the internet does not serve
   strangers. Since [ADR 0132](0132-devices-pair-by-link-and-compared-digits.md) it is a password the
   owner sets, also needed to add and remove devices.
5. **Without a domain name the server makes its own certificate.** The address then carries the
   certificate's fingerprint, and the app accepts only that certificate.
6. **All devices of a herd use one server.** The address travels in the pairing link. Keys do not
   depend on the server, so moving to another one needs no new pairing.
7. **The project runs no public server for now.**

## Alternatives

- **Radius, Pi's relay.** Its public API has no way to connect as a host, it keeps nothing for a device
  that is off, and its server code is not public.
- **Happy's server** (MIT). The same idea, and the source of three details here: numbered messages,
  asking for what came after a number, and one id per message against repeats. It needs Postgres or an
  embedded one, Prisma and Socket.IO, and does not run on Cloudflare.
- **MQTT, object storage, a shared drive.** They keep messages, but pairing, revoking and limits would
  still be ours, in a different form for each.
- **Tailscale or a tunnel.** Both sides must be on.
- **A public server of the project.** Easiest for owners, but it has to be paid for, watched and kept
  running. It can come later: it would be this program at another address.

## Consequences

- An owner with neither a server nor a Cloudflare account cannot connect devices yet.
- The server sees device ids, sizes and times, never content. A server that lies can drop or delay
  messages; it cannot read or forge them.
- Cloudflare's address may be hard to reach from mainland China without a proxy or an own domain (not
  measured). The connection follows the system proxy, like model requests (ADR 0098).
- On the free plan written rows are the tight limit, so a task's progress is sent in batches.
- Frozen default 1 ("AgentHerd has no server of its own") gets a clearer form with a new baseline
  version when the first server ships: the project runs none; the owner may run one that carries only
  ciphertext.
