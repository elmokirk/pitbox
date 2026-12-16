# Turn off, remove, undo

## Turn off: keep it in the workspace

```sh
pitbox deactivate <name>
```

Uninstalls the managed copies and marks the Skill Off; it stays in the workspace. One agent only: `pitbox deactivate <name> --harness <agent>`. Several Skills: `pitbox deactivate-selected --skills a,b`. Turn it on again with `pitbox activate <name>` and `pitbox sync`.

## Remove: delete it from the workspace

```sh
pitbox remove <name> --brief
```

The preview lists every agent copy it deletes. Show it, then apply with `--yes --expect <plan_ref>`.

- `--keep-installed` removes only the workspace Skill and leaves the agent copies.
- `pitbox remove --source <owner>/<repo>` removes every Skill of one Source.
- A Bundle member goes with its Bundle root; the preview names it.
- Removed Skills leave their Packs; a Pack can end up empty, and the preview says so.
- Copies in projects stay; the output warns. Clean them with `project.md`.

Before deleting, Pitbox saves each folder. The output names each backup and one restore command per folder. Pass these on to the user.

## Undo

Run the printed restore command. For a backup:

```sh
pitbox restore <backup>
```

Preview, then apply with `--yes --expect <plan_ref>`. If the original path now holds other content, restore refuses and names `--replace`, which saves the current content first. A printed `git -C <workspace> ...` command restores from the workspace history instead.

Backups rotate after 14 days or three per Skill and target; Git history does not.

## Request mode (no shell)

`lifecycle_request` with `action` `deactivate`, `unsync` (with `targets`) or `remove`. `pitbox requests approve <id>` applies the reviewed plan in one step. Check with `request_status`.

Never delete Skill folders or `_disabled-` folders by hand, and never run `npx skills remove`.
