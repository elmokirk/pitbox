---
title: Restore a backup
description: Put a Skill folder back after remove, update, edit, sync or a project change, with the pitbox restore command Pitbox printed.
navigation:
  group: How-To
  order: 26
---

# Restore a backup

Before Pitbox deletes or replaces a Skill folder, it saves the folder. The output of that command prints one restore command per saved folder. Run it to put the folder back, byte for byte.

## What Pitbox saves

These commands save the bytes they delete or replace: `remove` (also `--source`), `deactivate`, `unsync`, `update` (also `--from` and `--restore-snapshot`), `edit`, `sync` over an existing copy (also `--replace-divergent`), `project install` over an existing copy, `project remove` (also `--force`), `provenance set`, `pack export --replace`, `requests approve` for a proposal or a removal, and `restore --replace`. If the backup fails, the command stops before it deletes anything.

A backup lives in the workspace under `registry/_backups/<name>/<label>-<stamp>-<id>`, where the label names the place it came from (`workspace`, an agent such as `claude-code`, a project folder or `pack-export`). Its integrity record sits in `registry/_backups/.records/`. Both are ignored by Git.

Backups rotate: Pitbox keeps the last three per Skill and place, and everything younger than 14 days. A backup made in the current run is never removed by that run. Git history does not rotate: when a commit holds the folder byte for byte, the output says so too (`Also in Git: commit <id> holds <folder> byte for byte.`). See [Workspace history](../guide/workspace-history.md).

## Restore a folder

`remove` ends like this:

```text
PASS removed 1 Skill(s) from the workspace.
Saved before the delete. To put a folder back, run its command:
RESTORE ~/.claude/skills/frontend-design: pitbox restore "~/pitbox/registry/_backups/frontend-design/claude-code-20261215052109-72638d"
RESTORE skills/active/knowledge/frontend-design: pitbox restore "~/pitbox/registry/_backups/frontend-design/workspace-20261215052109-abda7b"
```

Copy one command. Without `--yes` it previews the restore; the preview's `Next:` line holds the apply command with `--yes --expect` and the plan reference. In JSON the same commands are in `data.restore[]` (for a batch `data.items[].restore[]`), each entry `{origin, backup, command}` or `{origin, commit, command}`. `--brief` carries the first three as `restore`.

- If the original path already holds the same bytes, restore reports `already-restored` and writes nothing.
- If it holds other content, restore refuses with `restore-conflict` and names `--replace`. `--replace` saves the current content first and prints its own restore command, so nothing is lost.
- If the workspace already holds a Skill of that name somewhere else, restore refuses; remove the other Skill first.
- A backup without a valid integrity record, or whose bytes changed after it was saved, is refused with `backup-invalid`.
- A Pack export destination must be local and outside the workspace, package, agent folders and the home's `AppData` and `Library` folders. Choose a folder other than the home folder itself, without hidden folders inside the home or linked ancestors along the path. A folder directly in your home must already contain a Pack export. To restore with `--replace`, the existing destination must contain a regular `skillpack.yaml` file.

Restoring a workspace folder refreshes the registry and, with history on, makes one commit. Run `pitbox harness audit` afterwards to compare the agent copies.

## When a run was interrupted

If a process ended after a delete but before it printed the restore command, `pitbox status` and `pitbox doctor` name the leftover (`unreported-delete`) together with the `pitbox restore` command of its backup. A temporary folder left by an interrupted restore is named `unfinished-restore`; the backup is unchanged, so delete that folder and run the restore again.

## Limits

Records protect against accidents and against Skill content, not against a process that runs as you; see [Backups and their records](../guide/trust-model.md#backups-and-their-records). Backups are local to the machine. To keep a version for longer than the rotation, rely on Git history or keep your own copy.

## Related

- [Remove a Skill](./remove-a-skill.md)
- [Workspace history](../guide/workspace-history.md)
- [Error codes](../reference/troubleshooting.md)
- [JSON contract](../reference/json-contract.md)
