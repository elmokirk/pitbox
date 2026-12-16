---
title: Workspace history
description: How Pitbox keeps a Git history of your workspace, what each write commits, and when it commits nothing.
navigation:
  group: Guide
  order: 42
---

# Workspace history

A workspace created by Pitbox 0.1.1 is a Git repository. After every command that writes Skill bytes, Pitbox makes one commit with exactly the paths that command wrote. Together with [backups](../how-to/restore-a-backup.md), this is how Pitbox keeps the promise that nothing gets lost: Git history does not rotate, backups do.

## What `init` sets up

With Git installed, `pitbox init` creates the folder as its own repository and makes a first commit. It writes `.gitattributes` with `* -text`, so Git stores every byte as written, whatever your `core.autocrlf` says. The `.gitignore` keeps machine-local state out of Git: private files, settings, the operations log, backups and install snapshots. Names such as `.env` and `*.log` are ignored only at the top of the workspace, and operating-system files (`.DS_Store`, `Thumbs.db`, `desktop.ini`) at the top, in `skills/`, its lifecycle and category folders and in `registry/`. Inside a Skill folder nothing is ignored by these rules, so a Skill that ships `.env.example` or a `.log` file is committed like every other file Pitbox installs. A `.env` file inside a Skill folder is installed into agent folders and recorded in the workspace history like every other Skill file; the output of a write that records history names it in a `skill-env-file` warning, and `sync`, `sync-all` and `project install` name it in their preview and apply. Pitbox never pushes, but keep secrets out of Skill folders.

Without a Git identity (`user.name`, `user.email`), Pitbox commits with a local fallback identity and says so. Without Git, `init` and `doctor` say "no history, backups only".

## One commit per write

With `preferences.history.auto_commit` set to `true`, these commands make one commit when they apply: `add`, `ingest-from`, `adopt`, `activate`, `deactivate`, `update`, `edit`, `remove`, `provenance set`, `restore` into the workspace, and `requests approve` when the approved action is one of these.

- The message is `pitbox <command> <skill> <version>`, or `pitbox <command> N skills` for a batch.
- The commit holds only bytes Pitbox wrote in this run, on paths that had no uncommitted changes before it. Your other changes, added to the Git index or not, stay out of the commit, and their Git index entries stay as they were. If you changed files while the command ran, the output names them in a `history-left-out` warning and leaves them uncommitted. A Skill folder with such a file stays out of the commit as a whole, so the history never holds a Skill version that never existed.
- If the command writes, moves, replaces or deletes a file that had uncommitted changes before the run (yours, or an earlier Pitbox write that was not committed), including a file inside a Skill folder the command moves or replaces, the command still applies, but Pitbox makes no commit for this run and leaves your Git index exactly as it was. A `history-not-committed` warning names those files where they are now and says what to do.
- Pitbox compares bytes with the Git index for files marked `assume-unchanged` or `skip-worktree`, even when `git status` hides the difference. A difference, including a file missing from a sparse checkout, counts as uncommitted state. The warning names the file and its flag.
- Pitbox prints `git add` and `git commit` commands only when the proposed commit passes its check, changes at most 30 files and every command fits into 2,000 characters. Git must resolve `user.name` and `user.email`, HEAD must be on a branch, and Git must have no running operation. The paths in scope must have no pending changes in the index or index flags that can hide edits. The commands name the exact files they commit in the current run's scope, including any eligible generated files. The text lists those files and JSON lists them in `commits`. Checking a proposed commit leaves the workspace's Git object store untouched.
- When a condition blocks these commands, Pitbox explains why and offers `git status` for inspection. You can set a missing identity for this workspace using `git config --local user.name` with your name and `git config --local user.email` with your email address. A later write on the affected Skill checks the conditions again.
- When another Skill folder has uncommitted changes, the warning names its files and offers a status command for that folder. Pitbox leaves the generated files out. The last commit can keep an older registry row until the next Pitbox write after you settle the other folder's changes. `pitbox validate` checks the files on disk.
- To keep a file out of the history, do not run the printed commands: move the file out of the workspace. The next Pitbox write that touches the Skill prints new commands.
- Pitbox generates `registry/skills.yaml` and `REPO_MAP.md` from the Skill folders. If you added your own version to the Git index, the write replaces the disk copy and keeps the version in the index. The `history-left-out` warning offers `git diff --cached` to inspect it and `git show` to print it. Redirect the latter into a file to keep it. The generated file stays out of the history until you deal with the index entry.
- A file that Pitbox writes into a Skill folder (a Skill taken in by `add`, `update` or `edit`), or that the last commit already holds, is recorded in the history even when a `.gitignore` names it (the workspace's, one the Skill ships, or a global one), because Pitbox installs it with the Skill. Pitbox adds such a file with `git add -f` and never edits your `.gitignore`.
- An untracked file you put into a Skill folder, including one covered by any ignore rule, makes Pitbox withhold the commit when it moves, replaces or deletes that folder. The warning names the file. If you choose to record it and the checks pass, the printed steps include `git add -f` for an ignored file. After a replace or delete, the file is in the backup the output names.
- On a partial failure, only the paths that succeeded are committed, and the output says so.
- A commit failure leaves the applied change on disk and warns about the cause. Pitbox moves HEAD before it updates the Git index. If the index update fails after HEAD moved, `commit-index-stale` names the paths and offers a status check. The next Pitbox write uses its record of that commit to repair the index entries that still equal their state before the commit. It keeps entries you added to the index in the meantime.
- On a detached HEAD a commit is still made, and the output says that it is on no branch, or, during a rebase, that it joins the rebased branch when you continue.
- Before HEAD moves, Pitbox checks each changed Skill and each changed registry row. A changed row must match its Skill's committed files. The commit adds no duplicate name, missing dependency or cycle. Existing errors elsewhere in HEAD do not block the commit. `pitbox doctor` reports errors in the latest commit under `last-commit`, with the relevant files and a status check when Git lacks files that are on disk. It reports ignored Skill files that Git does not hold under `skill-files-ignored`. See [Check health](../how-to/check-health.md).
- Commits skip hooks and signing (`--no-verify`) and are never empty. Ignored files outside Skill folders never enter a commit.

Commands that change only agent folders, project folders or ignored registry files make no commit: `sync`, `unsync`, `project install`, `project remove` and an approved sync request.

Pitbox never adds a remote and never pushes. To back up the history elsewhere, push it yourself.

## When Pitbox commits nothing

- The workspace sits inside a larger repository. `doctor` says why.
- `auto_commit` is off. It is on for workspaces created by 0.1.1 and off for existing ones. Preview with `pitbox settings set preferences.history.auto_commit true --check`, then run the printed apply command.
- Git is not installed.

## Use the history

Every write is a commit, so ordinary Git commands work: `git -C ~/pitbox log --oneline` lists them, and `git -C ~/pitbox show <commit>` shows what a command changed. When `remove` deletes a folder that a commit holds byte for byte, its output names that commit next to the backup.

## Related

- [Restore a backup](../how-to/restore-a-backup.md)
- [Trust model](./trust-model.md)
- [Settings reference](../reference/settings.md)
- [Change history](./change-history.md)
- [Create a workspace](../getting-started/create-a-workspace.md)
