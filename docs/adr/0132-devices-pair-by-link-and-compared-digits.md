# ADR 0132: Devices pair by a link and compared digits; the server's password decides who adds and removes them

- Status: Accepted (by the maintainer, 2026-12-23)
- Date: 2026-12-23
- Related: [A Herder on every device](../design/2026-12-18-one-herder-many-devices-design.md) (D6, D7,
  Q9), [0130](0130-each-device-has-its-own-herder.md),
  [0131](0131-the-owner-chooses-the-sync-server.md),
  [plan 024](../../plans/024-two-computers-pair-and-exchange-encrypted-messages.md), issue #278

## Context

Devices of one owner exchange messages through a sync server that must not read or forge them. A
computer cannot scan a QR code from another computer. The maintainer on removing a device
(2026-12-23): 「我觉得不能移除就重新连吧，太麻烦了」, so it must cost the others nothing. On who may
manage devices (2026-12-23): 「能不能拥有服务器就可以替换？」 and 「服务器搞个密码设置？」. If every
device could add and remove others, so could a stolen one.

## Decision

1. **Keys.** Each device has an Ed25519 pair, with which it signs in and signs every message, and an
   X25519 pair, to which others seal what is for it alone. Its id is the hash of its signing key. All
   devices share one herd key (32 random bytes with a version). Messages to all are encrypted with
   AES-256-GCM under a key derived from it. Everything uses the platform's `crypto.subtle`.
2. **Each device keeps the list of the others itself.** A message counts only when a device on that
   list signed it. The server alone cannot put a device on it.
3. **The server has a password, which its owner sets.** Making a herd, making a pairing link and
   removing another device need it. One link lets in one device. Whoever can log in to the server's
   machine can set a new password, so the owner of the server can always manage devices.
   - It is typed each time and kept on no device. The server keeps a salted hash.
   - After five wrong tries the server waits a minute, then longer, up to an hour. Each device has a
     count of its own and strangers share one, so a stranger cannot lock out a device.
   - It opens no message. Someone who has it, or the whole server, still needs a paired device whose
     owner confirms the digits.
   - What a device says about another one (it joined, it was removed) counts only when the server's
     list agrees, so a stolen device cannot talk the others into it.
4. **Pairing.**
   - A paired device makes a link: the server's address, the herd, a one-time secret and a one-time
     key. It works once, for 10 minutes.
   - The new device answers through the server. Before it learns the other side's random number it
     commits to its own (a hash), then both show six digits made from both sides' keys and numbers.
   - The owner compares and says yes on the paired device. Only then is the new device added and sent
     the herd key and the device list, sealed to it.
5. **Removing** needs the connection to the server. It cuts the other device off; then the removing
   device makes the next herd key and sends it, sealed, to each remaining one. They stay connected,
   pair with nobody and the owner does nothing. One that is off gets it when it comes back. When
   another key is as new (two removals at once, or one a removed device handed out before), the
   device that notices makes a newer one, so no removed device has the key in use.
6. **Leaving** erases the keys on that computer and needs no password. The others then change the key in the same way.
7. **A device that the server calls removed keeps its keys** until its owner leaves by hand, so a
   server that lies cannot erase them.
8. Keys are in `secrets.json` under `devices`, never in herd.db, a log, a card or a prompt.

## Alternatives

- **The link alone, without digits.** Whoever sees the link in a chat could join first, unnoticed.
- **Digits without the commitment.** Someone who has the link and runs the server could try keys until
  the six digits agree: a million tries take seconds.
- **Every device manages the others, without a password** (the first proposal). A thief could add a
  device of their own and remove the owner's.
- **Only the first device manages.** When it breaks, nobody can.
- **The server alone lets a device in, without a paired one.** Whoever breaks into the server could
  read everything.
- **A random access code instead of a password** (the first version of the server). Hard to remember,
  now that it is typed each time.
- **A new pairing after each removal.** Simplest, and what the maintainer refused.
- **A key per pair of devices instead of one for all.** No key change on removal, but each message is
  encrypted once per device, and the server's written rows (ADR 0131) grow with them.
- **A ready protocol (Noise, MLS).** MLS handles groups and removal, but no small library of it runs
  in Node, Electron and on a phone without a native part. Noise covers only two sides.

## Consequences

- The owner types the password, carries the link to the other computer and compares six digits, once
  per device.
- A stolen computer still receives messages until the owner removes it from another one.
- When every device is lost, the password makes a new herd on the same server. It starts empty.
- A removed device keeps what it already received.
- When every device is lost, the messages waiting on the server cannot be read again.
- An old message key is not erased, so someone who steals a device's keys can also read the messages
  the server still holds (30 days at most).
- This is our own combination of standard parts. Someone other than its author has to review it
  before a release.
