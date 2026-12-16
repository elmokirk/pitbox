---
title: Installation states
description: Compare installed Skills with your workspace and review the next safe action.
navigation:
  group: Guide
  order: 30
---

# Installation states

When a Skill covers some of its declared agent folders, the audit uses a count
such as **In 1 of 2 folders**. A missing target still identifies the agent
folder that has no installed copy.

Run `pitbox harness audit --json` or refresh **Installations** to compare all five installation folders. Each target has a `state`; the CLI supplies the classification, and the local UI and MCP `drift_report` use the same snapshot. MCP remains read-only and always marks the snapshot as potentially stale, with a CLI refresh hint.

| State | Label | Colour and logo shape | Meaning / next step |
| --- | --- | --- | --- |
| `in_sync` | In sync | Green filled dot | Content and recorded versions agree. |
| `older_copy` | Older copy installed | Yellow ring | Installed version is lower. Compare, then review installing the workspace version. |
| `differs` | Differs from workspace | Yellow ring | Installed copy has no version and different content. Compare before choosing. |
| `diverged` | Diverged from workspace | Yellow ring | Same version with different content: someone edited one of the copies. JSON `drift.kind: content`, `drift.direction: diverged`. Compare before choosing. |
| `changed` | Changed outside Pitbox | Yellow ring | Installed version is newer than the workspace. If the bytes differ too, JSON adds `drift.content_changed: true`. Compare before choosing. |
| `broken` | Broken link | Red cross | Link no longer resolves. Review removal or installation through Manage in agents. |
| `invalid` | Invalid Skill folder | Red cross | SKILL.md is missing, unsafe, unreadable or lacks name/description. The target includes a `reason`. Review the folder before removal. |
| `missing` | Not installed yet | Neutral outline | No usable folder serves a declared agent for an active Skill. Manage in agents. |
| `not_installed` | Not installed | Neutral outline | No copy in this folder; no uncovered declared reader. |
| `foreign` | Not in workspace | Blue square | Valid installed Skill has no workspace source. Bring into workspace after review. |

General agents can serve several declared readers. A missing own folder is not a missing installation if another installed target already serves that reader. Skill summary status considers every target, including agent-specific folders. Existing `kind`, `drift`, `status` and compatibility fields remain available. `behind` and `ahead` describe version differences only. The audit counts folders, not agents: `coverage {installed, total}` and the text `1/2 folders`, with the agents that read each folder in `visible_to`. Without the hash of the originally installed bytes, Pitbox cannot tell whether a difference is an edit or an earlier release; a refresh from a lower version can replace differing content and shows a backup for a copy.

## Compare and choose

Open the Skill's installation finding and choose **Compare**. The tooltip and Skill page identify installed and workspace versions and the number of differing files, including additions and removals. Bounded or unavailable comparisons are explicitly marked. The comparison page shows individual files and changed lines. File modification times describe observation, not version ancestry.

```bash
pitbox diff your-skill --target pi --json
pitbox sync your-skill --target pi --replace-divergent --json
pitbox update your-skill --from /reviewed/installed/copy --json
```

These write commands first preview changes. Review the printed confirmation command and plan reference before applying. **Install workspace version** backs up copied installs before replacement. **Keep this installed version** previews the existing update-from-copy flow. **Remove through Manage in agents** opens the existing removal review, including shared-folder warnings. An unversioned content difference does not prove who edited it or which copy is newer.

## Troubleshooting

- Red **Invalid Skill folder**: inspect the reported reason. A folder name alone does not prove it contains a Skill. For a managed Skill, review removal through Manage in agents. For an external folder without a workspace Skill, review and repair it manually before adoption; Pitbox does not offer an unsupported removal action or silently overwrite it.
- Red **Broken link**: its destination no longer exists. Review the link before installation/removal.
- Old snapshot: refresh Installations or run `pitbox harness audit --json`, then request MCP `drift_report` again.
- Yellow **Differs from workspace**: compare files. Copies without version history cannot distinguish an old upstream copy from a manual edit.
- **Bundle changed meanwhile; preview again**: another write changed files during inspection. Wait for that write, then request a fresh preview. The failed read does not apply changes.

Related: [Install targets and backups](../how-to/install-targets.md), [Local UI](../how-to/use-the-local-ui.md), [Command reference](../reference/commands.md), [Updates](../reference/update-all.md).
