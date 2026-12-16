---
title: Update All (Batch Update)
description: Check external skills with GitHub origins for updates and review a plan before applying it.
navigation:
  group: Reference
  order: 100
---

# Update All (Batch Update)

Checked sources include per-Skill security findings. Batch apply scans both changed and unchanged Skills and records successful final hashes, without unnecessary version bumps. High findings block the affected Skill, including in non-strict mode. Applying the checked plan updates eligible Skills and reports the blocked Skill in its own receipt row. After reviewing a false positive, supply `--allow-findings "<review reason>"` (1–1000 characters) on both check and apply. This explicit batch override also permits high findings under `--strict`; the installation guard still requires a recorded approval for the exact installed bytes. See [Security scan](../guide/security-scan.md) for rules, limitations and rescans before sync.

> Check GitHub-origin skills as a batch. A fast local preview lists the scope; `--check` fetches sources and reports material file differences without changing the workspace.

## How it works

The [local UI](../how-to/use-the-local-ui.md#update-skills-from-their-sources) runs the same `pitbox update --all --check --json` and `pitbox update --all --yes --expect PLAN_REF --json` commands, with no findings override.

```bash
# Offline scope preview (no source comparison)
pitbox update --all --json

# Fetch upstream once per repository and preview material changes
pitbox update --all --check --json

# Execute: actually updates skills
pitbox update --all --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

## What it does

1. **Collects** Active and Off Skills with a GitHub `origin_url` in their provenance
2. **Groups** them by unique repo (1 git clone per repo, not per skill)
3. **Checks** each skill's source files against the governed copy, ignoring registry-managed metadata and mirror-only frontmatter
4. **Updates** only skills where content actually changed
5. **Skips** unchanged skills with a warning (no unnecessary version bumps)
6. **Skips** Skills whose sources cannot be checked or have blocking scan findings and reports the reason per Skill

## Local changes and the upstream

Pitbox compares three things, each from a record: the bytes it last took from the upstream (`provenance_meta.source_digest`, and from 0.1.1 intake or update on also `taken_digest`, the same bytes in workspace form), the workspace now, and the upstream now. `pitbox update <name>` and `pitbox update --all` always compare against the recorded upstream, so both give the same answer for the same Skill. JSON carries the result as `direction` on each `check-update` plan item and as `data.state`, `data.upstream_changed` and `data.local_changes` on a single-Skill update.

| Upstream | Workspace | `update <name>` | `update --all` |
|---|---|---|---|
| unchanged | unchanged | no changes | unchanged |
| unchanged | local changes | `local changes, upstream unchanged`: nothing to update | skipped with `local-changes`, counted as unchanged |
| changed | unchanged | an update as usual (`direction: update`) | included |
| changed | local changes | the preview's first line says `This update replaces local changes`, lists the files, and applies only with `--yes --expect PLAN_REF`; the backup and its restore step are printed | left out with `replaces-local-changes` and the command `pitbox update <name>` |
| changed | no record | the preview says that Pitbox cannot tell the direction (`local-changes-unknown`) | included, with the same warning |

A kept edit (`pitbox update <name> --from <target id>`) counts as a local change.

Installed copies follow the same rule. A copy holds an edit only when its bytes match none of the states Pitbox wrote or holds (the workspace, the bytes last taken, the versions the last 20 updates replaced, the recorded workspace state or the last commit when the rest of the folder is unchanged). An older or untouched copy is named as `older-copy` with the step that refreshes it (a `pitbox sync` command only when the workspace has no local changes, since sync refuses those), never offered as something to keep, and never blocks. When the refresh after an upstream change would replace an edited copy, `update --all` leaves the Skill out (`edited-copy`, with `pitbox update <name> --from <target id>` to keep the edit or `pitbox update <name>` to replace it), and `pitbox update <name>` says first that it replaces an edited installed copy, needs `--yes --expect PLAN_REF`, and prints the copy's restore step. Without `taken_digest`, for a GitHub upstream Pitbox checks out the recorded revision and compares against it; without that evidence the direction is reported as unknown, never guessed. `--force` skips only the uncommitted-change guard; a batch never replaces local changes.

GitHub imports record `provenance_meta.upstream_name` and `upstream_path` before applying `--rename`, plus `origin_branch` for a selected branch. Batch and single-Skill updates use that exact source identity while keeping the governed local name. A name change alone is ignored during comparison; upstream instruction and companion-file changes still appear normally. Repositories on different recorded branches are fetched separately.

Legacy imports without those fields can use a recorded GitHub single-Skill folder URL (or the same repository's recorded ingest folder URL). An exact unrenamed match remains supported. An unresolved rename produces `source-mapping-required`; no approximate name is selected. Repair its mapping with the actual repository, branch and Skill folder:

```bash
pitbox provenance set local-skill --url "https://github.com/example/skills/tree/main/plugin/skills/original-skill" --yes
pitbox update --all --check --json
```

Review the new check before applying. A recorded folder that no longer exists produces `skill-not-in-source` and stays a warning rather than substituting a different source.

The reference binds the checked workspace files, source files, scope and update options. Apply fetches each repository once again and checks the complete batch before writing its first update. A changed source, changed workspace or changed options requires a fresh check. Keep `--no-sync`, `--force`, scan mode and findings reason the same on both commands when supplied. Batch update does not accept `--bump`; use it on an individual Skill update. The offline scope preview does not provide an apply reference.

An update prepares a complete replacement under ignored local state before touching the live Skill directory. If installation of that prepared tree fails, the old directory is restored. A failed restore preserves the old backup path for manual recovery instead of deleting it.
Update snapshots under `private/updates/` are retained for deliberate recovery rather than pruned automatically. Review storage usage before removing any older snapshot yourself; ignore rules affect only newly untracked snapshots, not historical private Git objects.
If a source or live Skill contains a symlink that the copy step cannot preserve safely, the update stops before replacing the live tree. Resolve the link deliberately; the updater will not silently omit it from a snapshot.

## Keep an installed copy

For a governed Skill, select an installed source explicitly:

```bash
pitbox update your-skill --from "<installed-copy-folder>" --no-sync --json
pitbox update your-skill --from "<installed-copy-folder>" --no-sync --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
```

Replace PLAN_REF with the preview's value. Review the changed file list, short SKILL.md diff and security findings. A `workspace-newer` warning means applying replaces newer workspace content; a `content-diverged` warning means the installed copy and the workspace differ and neither can be shown to be newer. Every installed-copy apply requires a matching reference, even when its version is ahead. Source or workspace changes invalidate it.

Material updates bump the version, preserve lifecycle and record a scan. Identical content keeps its version but still provides a verifiable plan and records the scan on apply. `--no-sync` leaves installed copies for a separate installation review. The local UI's **Keep this installed version** accepts only a fresh audited realpath for that Skill. Ordinary CLI folder sources remain supported.

Recovering an installed copy of the same Skill (`--from <target id>` or its folder) never changes which upstream the Skill tracks: origin, URL, base revision, path mapping and `source_digest` stay, and `provenance_meta.kept_edit` records the target the bytes came from. The [change history](../guide/change-history.md) records the recovery as `upstream:harness-copy`, and the update ledger records the installed source path with `origin: harness-copy`. Without `--from`, `update` never takes an installed copy; it names each copy with a different edit and the command that keeps it. When two agent copies hold different edits, `update <name>` stops with `divergent-copies` and prints one keep command per copy; keep one first. GitHub Skills remain in `update --all` scope; see [Local changes and the upstream](#local-changes-and-the-upstream) for what the next update does with the kept edit. A deliberate replacement from another external source keeps the existing replacement behavior and previews **Source tracking changes from … to …** before confirmation.

### Troubleshooting installed recovery

If the selected copy is no longer audited, refresh Installations and choose it again. A copy of another Skill cannot replace this one. If the plan changed, compare again and use the new reference; do not reuse an old approval. See [Install targets](../how-to/install-targets.md), [Local UI](../how-to/use-the-local-ui.md) and [Skill lifecycle](../guide/skill-lifecycle.md).

## Restore a snapshot

Review the latest snapshot before replacing the current Skill. Add `--force` to both commands if you intend to replace uncommitted workspace edits.

```bash
pitbox update your-skill --restore-snapshot --json
pitbox update your-skill --restore-snapshot --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

The reference covers the selected snapshot id, its file tree and the current Skill file tree. A changed snapshot, a new latest snapshot or a changed workspace invalidates approval. A supplied mismatched reference refuses before any write, including creation of the recovery snapshot. Non-interactive restore requires `--expect`; `--force` does not override it. Text previews print the ready command too.

## JSON contract

```bash
# Fetch and inspect changes without applying them
pitbox update --all --check --json
# inspect plan[].changed and file counts before deciding

# Execute
pitbox update --all --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
# inspect the actions for updated skills and any errors
```

## UX: warnings before execution

The default JSON preview shows the scope without cloning. Use `--check --json` for an upstream comparison BEFORE applying. You see:
- How many repos will be checked
- How many skills are in scope
- Per-skill version, source repo and material added/changed/removed file counts with `--check`

Collision and error warnings appear BEFORE execution:
- `skill-not-in-source`: skill missing upstream, skipped.
- `unchanged`: no version bump needed.
- `clone-failed`: clone error; check the other results.

## Scope

The batch reports GitHub-sourced Inbox Skills in `data.inbox_excluded`. To review an update for one Inbox Skill, run `pitbox update your-skill`. Active Skills refresh existing supported installations in the same reviewed plan. Off Skills stay Off. Use `--no-sync` on both check and apply to leave installations untouched. For the three reviewed workflows, see [Update or activate a batch](../how-to/update-or-activate-a-batch.md).

Only Skills with a **GitHub origin_url** in their provenance are included. Skills from local directories or ZIP files are excluded (use `pitbox update <skill> --from <local-path>` for those).

## Error handling

| Code | Meaning | Recovery |
|---|---|---|
| `clone-failed` | git clone failed for a repo | Check repository access and retry the affected Skills after previewing again |
| `skill-not-in-source` | Skill not found in the cloned repo | Check for an upstream rename. |
| `update-failed` | Individual update error | Run `pitbox update <skill> --from <url>` for the full diff and rollback |

### Troubleshooting batch approval

If the plan changed or `--expect` is missing, rerun `update --all --check --json` and use the new `data.plan_ref`. For a Skill with High findings, resolve the source or explicitly review the findings with `--allow-findings "<reason>"` on both check and apply. The CLI exits 1 when any item fails. Use `data.items` and `data.updated` to see which Skills completed. Installed-copy refreshes preserve backups as described in [Install targets](../how-to/install-targets.md).

## Related pages

- [Commands](./commands.md) for update flags.
- [JSON contract](./json-contract.md) for supported output.
- [Skill lifecycle](../guide/skill-lifecycle.md) for the update flow.
- [Troubleshooting](../how-to/troubleshoot.md) for failures.

In the local UI, high findings direct you to review the affected Skill with `pitbox update <name>` (preview only). The UI cannot override scan findings. `--allow-findings "<reason>"` is supported only with `update --all`, on both the reviewed check and matching apply command; it is not a single-Skill update flag.
