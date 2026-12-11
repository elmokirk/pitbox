---
title: Choose install folders
description: Install or remove selected Skills in individual agent folders and resolve changed copies safely.
navigation:
  group: How-To
  order: 20
---

# Choose install folders

Use one workspace copy and choose exactly which folders receive it. Sync requires a Skill that is Active and enabled, plus a compatible target. Target-specific removal also accepts Skills in Inbox or Retired Skills with verified copies. Preview each operation, review its paths, then repeat it with `--yes --expect PLAN_REF`, replacing `PLAN_REF` with `data.plan_ref` from the JSON preview.

| Target | Folder | Available when |
|---|---|---|
| `claude-code` | `~/.claude/skills` or `CLAUDE_CONFIG_DIR/skills` | Always |
| `agents` | `~/.agents/skills` (General agents) | Always |
| `pi` | `~/.pi/agent/skills` | `~/.pi` exists |
| `opencode` | `~/.config/opencode/skills` or `XDG_CONFIG_HOME/opencode/skills` | The OpenCode config folder exists |
| `cursor` (alias `grok-build`) | `~/.cursor/skills` (Grok Build's own folder) | `~/.cursor` exists |

Pitbox creates the `skills` subfolder on the first installation. Every target receives a copy; v0.1 has no link mode. General agents is read by Codex, Grok Build, OpenCode and Pi, and by [other agents](#other-agents-that-read-general-agents). `--target codex` selects `agents` and prints a note on stderr. Removing from `agents` affects all four readers. A plan warns when a Skill will remain in both General agents and an agent's own folder.

Project folders are separate: see [Project Skills](project-skills.md). `pitbox project install` uses only `claude-code` and `agents` and never writes the global folders above.

## Other agents that read General agents

`~/.agents/skills` is a shared convention, not a Pitbox folder. Besides the four supported readers, these agents read it according to their own docs (checked 2026-12-04): [Amp](https://ampcode.com/docs/customize/skills), [Gemini CLI](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md), [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills), [Goose](https://block.github.io/goose/docs/guides/context-engineering/using-skills), [Junie](https://junie.jetbrains.com/docs/agent-skills.html), [Kimi Code CLI](https://www.kimi.com/code/docs/en/kimi-code-cli/customization/skills.html), [Kiro CLI](https://kiro.dev/docs/skills/) (3.7.1 and later), [Roo Code](https://docs.roocode.com/features/skills), [Warp](https://docs.warp.dev/agents/capabilities/skills), [Windsurf](https://docs.windsurf.com/windsurf/cascade/skills) and [Zed](https://zed.dev/docs/ai/skills). A Skill you sync to `agents` can therefore appear in these agents too. Pitbox does not test them and does not show them as targets; removing a Skill from `agents` also removes it for them.

## Shared folder or the agent's own folder

Pi reads `~/.agents/skills` (General agents) natively, so every Skill synced there
already works in Pi. Use `~/.pi/agent/skills` only for Pi-only Skills, such as testing
a Skill specifically in Pi. Pitbox creates that Skills subfolder on the first
installation when `~/.pi` exists; otherwise the Pi target is unavailable.
OpenCode and Grok Build likewise have optional own-folder targets,
available when their config folders exist; General agents already serves them.

A Skill in both folders is visible twice. Pi keeps the first discovered Skill and
warns about the name collision, as described in its
[Skills documentation](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md).
Pitbox warns with `double-visibility` in the plan for any of these own folders plus
General agents. Choose one destination for a Skill. Never join these folders with
a junction or symlink.

## Linked target folders

If an own target resolves to another target folder, audit marks it `linked` with
`linked_to` naming that target. The UI omits linked aliases from per-Skill views;
the Guide explains shared folders and doctor reports the link. This is one physical copy. Installs,
refreshes, removals and adoption through the alias are refused; manage the canonical
folder instead. In the row menu, **Manage in agents** is the single path for target
removal: untick the destination, review the shared-folder warning, then confirm.

Run `pitbox doctor --json` to check links without changing them. If the agent
already reads the shared folder, remove only the directory junction with `rmdir`
on Windows, or only the link with `rm` on POSIX after checking its destination.
Pi reads `~/.agents/skills` natively. Never recursively delete the shared folder.

## Install in Pi only

```bash
pitbox sync your-skill --target pi --json
pitbox sync your-skill --target pi --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
```

Own-folder installation uses a bounded local copy, without the upstream installer. Shared and Claude Code installations continue to use the pinned installer. `data.invocation` is empty for local copies. Without `--target`, batch sync keeps the compatible enabled shared-folder defaults. Bundle install (`library install`) and alignment across agent folders keep those defaults too.

## Install or remove a selection

```bash
pitbox sync-all --skills your-skill,your-helper --target pi,opencode --json
pitbox sync-all --skills your-skill,your-helper --target pi,opencode --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
pitbox deactivate your-skill --harness opencode --json
pitbox deactivate-selected --skills your-skill,your-helper --harness pi,opencode --json
pitbox deactivate-selected --skills your-skill,your-helper --harness pi,opencode --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
```

Target-scoped removal also accepts Skills in Inbox (`inbox`) and Retired Skills (`deprecated`) with installed copies. It keeps lifecycle unchanged. Other targets keep their files. Omit `--harness` for global deactivation, which keeps the active Skill in its folder and sets it Off. Batch execution returns a receipt ID; read it with `deactivate-selected --status RUN_ID --json`, or retry incomplete Skills with `--resume RUN_ID --yes --json`. Resume retains the reviewed target selection. Divergent, broken or invalid copies block removal. A selected batch lists blocked Skills and skips them instead of deleting them.

## Keep the workspace version after a conflict

First compare the copies using `pitbox diff your-skill --target pi` when that command is available in your build. Then preview explicit replacement:

```bash
pitbox sync your-skill --target pi --replace-divergent
pitbox sync your-skill --target pi --replace-divergent --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

The plan lists added, removed and changed files with counts, and `backup_dir` under `registry/_backups/your-skill/pi-<yyyymmddHHMMss>-<6 hex>/`. That folder directly contains the old installed files. Files and targets changed after preview invalidate approval. Without the explicit flag, divergent copies remain protected.

## Backups before overwriting copies

Every copied installation is preserved before refresh, explicit replacement or update re-sync. Native installs move the old folder first; across filesystems they copy it fully before removing it. External installer refreshes copy the old folder before running, leaving it available to the installer. If the installer fails or produces a mismatching bundle, Pitbox restores that old copy and retains its backup. Links are not backed up; plans say so.

After a successful write, Pitbox keeps the latest three backups per Skill and target **and every backup younger than fourteen days**. Four refreshes today therefore keep four backups. Receipts list `backup_dir` and `pruned_backups`: single sync/update uses `data.backups`, batch sync uses each action's `backups`, and alignment across agent folders uses its action's `backups`. To recover an edit, inspect the backup and copy the wanted files back deliberately before previewing the next sync.

On first backup, Pitbox writes `registry/_backups/.gitignore` containing `*`, protecting older workspaces too. New workspaces also ignore `registry/_backups/` at the root. Ignore rules cannot untrack files already committed; review those separately.

## Troubleshooting

- Linked target refused: use the target named in the message. Doctor explains whether an unnecessary junction can be removed.
- Target unavailable: create the agent's config folder through its normal setup, then preview again.
- Conflict on removal: compare the copies, choose which version to keep, then preview removal again.
- Replacement refused: include `--require-plan --json`, and include `--expect` on apply. Obtain a fresh reference after any change.
- Native copy refused: links, special files, more than 10,000 files, depth over 32, or total size over 64 MiB need manual review. Replacement does not follow links. Backup paths must remain inside the workspace. Cross-volume writes fall back to copy-then-remove; a failed backup stops the overwrite.
- Installer failed or verification failed: the prior copied installation is restored. Inspect the error's backup path and resolve the installer problem before retrying. If restoration itself fails, keep the backup and restore it manually.

See [sync Skills](./sync-skills.md), [supported agents](../reference/harnesses.md), [JSON contract](../reference/json-contract.md), and [troubleshooting](./troubleshoot.md).
