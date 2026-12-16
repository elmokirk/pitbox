---
title: Sync Skills to Agents
description: Choose skills and targets interactively, preview a batch, and inspect the installed mode.
navigation:
  group: How-To
  order: 10
---

# Sync Skills to Agents

Install with `npm i -g @pitbox/cli` and create a workspace with `pitbox init` first.

Supported: Claude Code, Codex, Grok Build, OpenCode and Pi: global skill sync, plus project installs from your workspace (pitbox project). See [Project Skills](project-skills.md).

## One workspace owns the global Skill set

Global targets belong to the OS user, not to the current workspace. Two workspaces with the same Skill name can write the same target; v0.1 has no cross-workspace ownership warning or cross-workspace write lock. Existing drift checks are not proof of workspace ownership.

Use one workspace per machine for the global agent folders. Replaced and removed copies are saved first and can be restored ([Restore a backup](./restore-a-backup.md)). Refresh Pitbox-managed Skills with `pitbox sync`, not with the installer's own update command ([Installer updates](./installer-updates.md)). Before switching workspaces, inspect `pitbox status` and `pitbox harness audit`, review the source and destination in the sync plan, and back up changes you need. Use an isolated OS home for automated experiments, not just another workspace folder. Project-local installation is deferred.

## Select a skill and target

In a terminal, run `pitbox sync` to type a skill search and select active skills with Space, then choose the target agent for each. For a known skill:

```bash
pitbox sync pitbox --target opencode
```

The CLI shows one plan entry per physical destination and names every agent that will load it, plus additional readers. v0.1 always requests `--copy`; linking is on the [roadmap](../roadmap.md) for a later release. Only active portable Skills can sync. Copies need a re-sync after source changes.

Text previews show each skipped installation's reason and conflict options. If every entry is skipped or already installed, there is no `Next:` apply command. Compare the copies or request a reviewed replacement instead, for example `pitbox sync pitbox --target pi --replace-divergent`. A replacement preview lists added, changed and removed files and the backup folder before approval. Copy the preview's `Next:` command to apply; successful apply output does not repeat it. Stale references name the exact command for a fresh preview. Batch previews name up to 20 Skills per batch with their actions, followed by the remaining count.

Claude Code has its own folder. General agents (`agents`) serves Codex, Grok Build, OpenCode and Pi together. Available Pi, OpenCode and Grok Build own folders are separate targets; see [choose install folders](./install-targets.md).

Use `--target agents` for the shared group. `pitbox deactivate your-skill --harness agents` previews group removal while keeping the Skill active. Use `--harness pi` for only the Pi copy. `deactivate-selected --skills your-skill,your-helper --harness pi,opencode` scopes a batch to those folders. Omit `--harness` for global deactivation. Verified removal sets `enabled: false` and keeps the Skill in `skills/active/`. Off Skills are skipped by bulk sync. Review `pitbox activate your-skill` to turn a Skill on before syncing it. Real-path aliases count as shared storage and cannot be removed independently.

From **Packs**, choose **Manage in agents** to review installs. The dialog lists each excluded Skill, the Off Skill that blocks it, and the `off-skill` code. Open the blocking Skill, choose **Turn on**, confirm the review, and reopen the Pack to plan the install.

Only old Codex and `~/.opencode/skills` folders remain legacy locations with manual move hints. Agent-specific folders are first-class targets, listed per Skill in audit JSON.

Incomplete installation folders and broken links are marked invalid and also skipped by alignment. Both `harness audit --json` and `harness sync --json` use the same canonical destination mapping; a successful installer exit is verified against a reachable `SKILL.md`.

Copy drift compares the complete installable bundle, including references and scripts, with YAML formatting and mirrored author/version/schema metadata normalized. Versions are checked separately. This avoids false drift immediately after adoption. If an installed copy has changed without a clear version direction, `sync`, `sync-all` and `harness sync` skip it for review. Inspect the differing files before choosing an update; a matching `SKILL.md` alone does not authorize replacement.

In scripts, specify both the skill and target. Missing inputs fail with a JSON error; `--json` never prompts:

```bash
pitbox sync pitbox --target opencode --json
pitbox sync pitbox --target opencode --yes --json
```

Pitbox pins `skills@1.11.0`. It disables installer telemetry and passes `--no-config` on managed add and remove so the installer's YAML settings cannot change the approved operation. npm can contact its configured registry when resolving the installer. See [Installer updates](./installer-updates.md) and [supported agents](../reference/harnesses.md).

During adoption, Pitbox can verify global lock entries with matching hashes from `skills@1.7.4` and `skills@1.11.0`, or with a matching Git tree hash. If Pitbox could not verify the connection between the entry and the copy, a sync that would replace the copy skips that target and reports `foreign-installer-entry`. Review the original installation before previewing another sync.

This can happen even for an unchanged `skills@1.11.0` copy with files in `node_modules`, a `.pyc` file outside excluded directories or a file larger than 1 MiB. Adoption can still stage the local files for review.

## Sync a batch

Preview all active portable skills destined for OpenCode:

```bash
pitbox sync-all --target opencode --json
pitbox sync-all --target opencode --yes
pitbox sync-all --target opencode --max-batches 1 --yes --json
```

Without `--target`, `sync-all` uses each skill's compatible enabled targets. The preview lists source/target batches. Shared and Claude Code batches pass explicit names to the pinned installer; own-folder batches use bounded local copies. Progress is printed per batch. After the installer exits, each applied Skill must match its complete source bundle; a zero exit with missing references fails that batch. A failed batch is reported while the others continue; inspect `--yes --json` for `actions[]`, `errors[]` and `data.run_id`. Only Skills that are Active and enabled are eligible for sync.

Executed batches write a receipt under ignored `private/local/sync-runs/`. To inspect or retry a partial run:

```bash
pitbox sync-all --status <run-id> --json
pitbox sync-all --resume <run-id> --json
pitbox sync-all --resume <run-id> --yes
```

A resume skips completed batches and retries failed or pending ones. If any installable source file, version, target plan, or requested install mode changed, it stops and asks for a fresh preview. One workspace-wide install lock prevents simultaneous `sync-all` runs, including fresh runs with different receipt IDs. Each batch blocks concurrent edits from its final eligibility check through verification of the installed copies. The receipt is local to this checkout; cancellation takes effect between installer batches.
`--max-batches N` intentionally pauses after N newly processed batches. The JSON result reports `data.paused: true`, `data.pending`, and the run ID; it exits successfully when the only remaining work is that deliberate pause. Use `--resume <run-id> --yes` to continue. Each batch rechecks existing copies before installing, so a new local edit becomes a conflict instead of being overwritten.

## Recover after a failed add installation

If `add --install` fails after activation, the source stays active in the workspace. Captured installer stderr appears in text mode with terminal control sequences removed; `--json` keeps diagnostics inside its error envelope. Do not repeat `add`. Fix the reported cause and inspect the named destination: an installer can fail before copying anything or after writing only part of the bundle. A failed new installation has no previous copy to restore and can leave that partial folder behind.

If the destination is missing, review a fresh ordinary sync plan:

```bash
pitbox status
pitbox sync your-skill --target agents --require-plan --json
pitbox sync your-skill --target agents --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

Replace `PLAN_REF` with the immediately preceding preview's `data.plan_ref`. Do not reuse the failed add plan.

If a partial destination exists, ordinary sync can report `skip` and an `install-conflict` warning, even when the JSON preview exits successfully. This is a preview of a conflict, not an installation success. Applying that ordinary plan refuses the conflicting copy without replacing it. A matching `SKILL.md` is insufficient when a required reference or another bundled file is missing.

Inspect the partial folder and preserve any local changes you need. To replace it with the canonical workspace bundle, request a **new** replacement preview:

```bash
pitbox sync your-skill --target agents --replace-divergent --require-plan --json
```

Review the added, changed and removed file lists in `plan[].diff`, the source and target, and the workspace-local `backup_dir`. The preview does not copy files. If replacement is what you want, explicitly confirm with the replacement preview's own `data.plan_ref`:

```bash
pitbox sync your-skill --target agents --replace-divergent --require-plan --expect REPLACEMENT_PLAN_REF --yes --json
```

Replace `REPLACEMENT_PLAN_REF` with that new value; neither the failed add reference nor the ordinary sync reference approves this replacement. Apply backs up the partial copy before replacing it, and returns the actual backup path in `data.backups`. Check that backup and the complete installed bundle, including references, then run `pitbox harness audit --json`. The canonical source and neighboring installations are preserved. If source or destination changes after preview, inspect a fresh plan before confirming again.

## Diagnose a discrepancy

```bash
pitbox harness audit --json
pitbox search pitbox --json
```

If an expected installation is missing, check the target ID in `registry/harnesses.yaml` and the `observed` or `observed_modes` output. See [troubleshooting](./troubleshoot.md) for installer failures, [commands](../reference/commands.md) for flags, and [JSON contract](../reference/json-contract.md) for the machine response.

Pitbox backs up the reviewed copies before removing them. It removes native copies locally and calls the pinned installer for installer-owned copies, so the installer can update its own lock. If the lock still points to a Pitbox snapshot, Pitbox keeps that snapshot. A failed removal keeps the lifecycle unchanged. Preview again after repairing a failed action.

The picker offers General agents, Claude Code and available compatible own folders. A plan warns when an agent would see both shared and own copies.

If a legacy copy blocks sync, move or delete the named Skill folder yourself after review, then repeat the displayed sync command. Pitbox never moves legacy files.

Concurrent workspace writes fail immediately with `Another Pitbox action is running`. Nothing is changed by the refused action. Wait for the named action to finish and retry; abandoned locks clear on retry after five minutes, while live processes keep their lock.
