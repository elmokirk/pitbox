---
title: Paths with non-ASCII characters
description: What Pitbox does when the home folder, the workspace or an agent folder holds a space or a character such as Ä, and what to check.
navigation:
  group: How-To
  order: 28
---

# Paths with non-ASCII characters

A user folder named `Jörg`, or a workspace in `~/Meine Skills`, works with Pitbox 0.1.1.

## What changed in 0.1.1

On Windows with Node 24.11.1, two Node functions fail on a path that holds a non-ASCII character such as `Ä`: `fs.rmSync` silently deletes nothing, and `fs.cpSync` on a folder crashes or writes into a wrongly encoded folder name. In 0.1.0 this broke `pitbox init`, left the write lock behind and made "removed" untrue.

Pitbox 0.1.1 does not use those two functions. Every delete and copy goes through one module that checks its own result:

- After a delete, a path that still exists is an error (`delete-unverified`), never a success.
- After a copy, every file is compared byte for byte, every link by its target and every folder by type. A difference is an error (`copy-unverified`).
- A copy recreates links as links and never follows them. On Windows a folder link becomes a junction. A link that cannot be recreated stops the copy with `copy-unverified`.

The checks run for every path, not only for non-ASCII ones.

## What to check

- Run `pitbox doctor` after `pitbox init`; it checks the workspace, Git and the installer pin.
- If a command reports `delete-unverified` or `copy-unverified`, nothing was claimed that did not happen: read the named path, close any program that holds a file in it, and run the command again. A `delete-unverified` error names the backup when the delete could neither finish nor be undone.
- The pinned `skills` installer that serves Claude Code and General agents is a separate program. If it fails on such a path, Pitbox reports the failure and leaves the previous copy in place.

## Related

- [Installation](../getting-started/installation.md)
- [Troubleshooting](./troubleshoot.md)
- [Error codes](../reference/troubleshooting.md)
- [Restore a backup](./restore-a-backup.md)
