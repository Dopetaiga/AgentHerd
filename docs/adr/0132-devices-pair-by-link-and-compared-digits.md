# ADR 0132: Devices pair by a link and compared digits; removing one gives the rest a new key by itself

- Status: Proposed
- Date: 2026-12-23
- Related: [A Herder on every device](../design/2026-12-18-one-herder-many-devices-design.md) (D6, D7,
  Q9), [0130](0130-each-device-has-its-own-herder.md),
  [0131](0131-the-owner-chooses-the-sync-server.md),
  [plan 024](../../plans/024-two-computers-pair-and-exchange-encrypted-messages.md), issue #278

## Context

Devices of one owner exchange messages through a sync server that must not read or forge them. A
computer cannot scan a QR code from another computer. The maintainer on removing a device
(2026-12-23): 「我觉得不能移除就重新连吧，太麻烦了」, so it must cost the others nothing.

## Decision

1. **Keys.** Each device has an Ed25519 pair, with which it signs in and signs every message, and an
   X25519 pair, to which others seal what is for it alone. Its id is the hash of its signing key. All
   devices share one herd key (32 random bytes with a version). Messages to all are encrypted with
   AES-256-GCM under a key derived from it. Everything uses the platform's `crypto.subtle`.
2. **Each device keeps the list of the others itself.** A message counts only when a device on that
   list signed it. The server's list only decides who may connect.
3. **Pairing.**
   - A paired device makes a link: the server's address, the herd, a one-time secret and a one-time
     key. It works once, for 10 minutes.
   - The new device answers through the server. Before it learns the other side's random number it
     commits to its own (a hash), then both show six digits made from both sides' keys and numbers.
   - The owner compares and says yes on the paired device. Only then is the new device added and sent
     the herd key and the device list, sealed to it.
4. **Removing.** The removing device cuts the other off at the server, makes the next herd key and
   sends it, sealed, to each remaining device. They stay connected, pair with nobody and the owner
   does nothing. One that is off gets it when it comes back.
5. **Leaving** erases the keys on that computer. The others then change the key in the same way.
6. **A device that the server calls removed keeps its keys** until its owner leaves by hand, so a
   server that lies cannot erase them.
7. Keys are in `secrets.json` under `devices`, never in herd.db, a log, a card or a prompt.

## Alternatives

- **The link alone, without digits.** Whoever sees the link in a chat could join first, unnoticed.
- **Digits without the commitment.** Someone who has the link and runs the server could try keys until
  the six digits agree: a million tries take seconds.
- **A new pairing after each removal.** Simplest, and what the maintainer refused.
- **A key per pair of devices instead of one for all.** No key change on removal, but each message is
  encrypted once per device, and the server's written rows (ADR 0131) grow with them.
- **A ready protocol (Noise, MLS).** MLS handles groups and removal, but no small library of it runs
  in Node, Electron and on a phone without a native part. Noise covers only two sides.

## Consequences

- The owner has to carry the link to the other computer and compare six digits, once per device.
- A removed device keeps what it already received.
- When every device is lost, nothing on the server can be read again.
- An old message key is not erased, so someone who steals a device's keys can also read the messages
  the server still holds (30 days at most).
- This is our own combination of standard parts. Someone other than its author has to review it
  before a release.
