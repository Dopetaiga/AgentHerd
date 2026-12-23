# ADR 0134: The data folder moves, and the home becomes a link to it

- Status: Accepted (by the maintainer, 2026-12-23, issue #157)
- Date: 2026-12-23
- Related: [02-architecture §5](../spec/02-architecture.md), [0129](0129-herd-db-changes-are-kept-in-an-append-only-log.md),
  [#157](https://github.com/zszz3/AgentHerd/issues/157), [#189](https://github.com/zszz3/AgentHerd/pull/189) (closed)

## Context

An owner wants the data on another drive. Until now they copied the folder by hand and set
`AGENTHERD_HOME`, for the app and for the terminal separately. `herd.db` also keeps absolute paths:
the folders of tasks that had no project, and the owner's pictures. After a copy by hand they still
name the old folder.

A first try (#189) kept the place in a file and checked it, with a lease and its permissions, on
every start. On a computer with the Codex sandbox that check refused to start AgentHerd at all. It
also copied `herd.db` with `VACUUM INTO`, which does not fit the change log (ADR 0129).

## Decision

设置 → 关于 → 数据目录 → 更改 moves the data. The app stops the host, copies the whole folder as files,
compares the copy, and makes `~/.agentherd` a link to the new folder (a junction on Windows).

- **Nothing learns a new path.** The app, the CLI, `herd.db` and the agents keep using the home. A
  normal start checks nothing, except when the home is missing.
- **The place is checked once, at the move:** on this computer, empty, writable, private to the
  owner, with room for the data and 200 MB more, and not inside the data or around it. No task may
  be working. The host must stop by itself; after a kill nothing is copied.
- **The switch comes last.** The old folder is renamed to `<home>.moving`, the link is made, then the
  old folder becomes `<home>.old-<time>`. It is never deleted. When the home is missing and
  `<home>.moving` is there, the next start renames it back.
- **A missing drive is said, not replaced.** While the link leads nowhere the app asks for the drive.
  It never makes an empty home.
- **The guard list protects every copy:** the home, the folder it links to, and the old folders
  beside it.
- `AGENTHERD_HOME` still wins. The page then says so and offers no change.

## Alternatives

- **Keep the new path in a file or in the settings.** Every program must read it before anything
  else, and the paths in `herd.db` would need rewriting.
- **Set `AGENTHERD_HOME` for the owner.** On macOS a value from `launchctl setenv` does not last, and
  the terminal reads another place.
- **Move the files instead of copying them.** A failure in the middle would split the data.

## Consequences

- The data takes twice its room until the owner deletes the old folder.
- After a second move the folder in between stays where it was. It is not beside the home, so the
  guard list does not know it.
- A disk without file permissions (exFAT) is refused on macOS, because `secrets.json` would be open
  to every account. Network drives are refused.
- A backup tool that does not follow links saves only the link, not the data.
