---
name: skill-lifecycle-manager
description: Operate the full Skill lifecycle in a Pitbox workspace as a standard operating procedure - intake, ingest, review, activation, harness sync, deactivation, and retirement. Use when the user says to ingest, activate, deactivate, sync, unsync, review, or retire a skill or skill library, asks what is installed where, or wants to move skills between harnesses and the workspace.
metadata:
  author: pitbox
  version: 1.3.0
  schema_version: 1
---

# Skill Lifecycle Manager

Standard operating procedure for every skill that enters or leaves a Pitbox workspace (for example `your-workspace/`). One skill, one owner path, one lifecycle. The canonical source is always the Git workspace; harness copies are projections.

Every mutating command below previews its plan first. Run it without `--yes`, show the plan, and add `--yes` only after the user confirmed it.

## State model

```
intake (ingest/raw) -> in-progress -> active (synced) -> deprecated
                             ^                    |
                             +----- deactivate ---+
```

- `intake`: untouched source, nothing is transformed without the ingest step.
- `in-progress`: governed and valid, but not installed into harnesses and not trigger-loaded.
- `active`: eligible for harness sync; the registry records which harnesses actually hold a copy.
- Skills with privacy flags (`personal_context`, `personal_workflow`, `personal_dependencies`) stay private and never bulk-sync.

## SOP: ingest new skills

1. Bring the source in with `pitbox ingest-from <source>` (Git URL, archive or local path). `pitbox status` lists the staged Skills as `in-progress`; review each, then `pitbox activate <name>` after its preview.
2. Detect duplicates before accepting: the same skill name twice (across or inside sources) -> resolve with the user, rename with a family prefix (for example `your-library-`), document the rename. `pitbox duplicate-audit` lists existing collisions.
3. Placement: standalone skills land in `skills/in-progress/<category>/<name>`; a library whose members reference parent-relative files (`../../shared/`) stays a nested tree. Never flatten a library whose links would break.
4. Every skill gets a `skill.yaml` with `lifecycle: in-progress` and `publication: private`; category and library match `registry/libraries.yaml`.
5. Validate: `pitbox validate`, then mirror frontmatter with `pitbox metadata-sync <skill|--all>`. Stop and report on any error.

## SOP: provenance tagging

Every skill carries `provenance_meta` in its `skill.yaml`:

```yaml
provenance_meta:
  layer: internal        # internal (own/agent-built) | external (pulled) | official (third-party official)
  author_handle: your-handle
  origin: hand-written   # hand-written | skillify | skill-creator | github | zip | harness-adoption | ...
  labels: [core, daily]
  custom:                # free user area (client, priority, ...)
    priority: high
```

Rules: `layer` = ownership (whose skill family), `origin` = how it was produced (values are user-extensible). Ask the user once per batch when the origin is ambiguous. Set provenance at ingest time; never leave skills untagged silently. External skills need `origin_url`.

Commands:

- `pitbox provenance list` - audit view.
- `pitbox provenance set <name|--all|--library L|--group P> --layer internal --origin hand-written --handle your-handle --labels core,daily` - preview, then `--yes`.
- Afterwards `pitbox registry build` refreshes the projections; `pitbox registry report --json` exposes layer, origin, labels and custom fields per skill.

## SOP: review and activation

1. Review a candidate in `skills/in-progress/`: description trigger quality (one positive and one adjacent-negative case), scope, runtime claims. `pitbox trigger-audit` shows overlapping descriptions.
2. Activate: `pitbox activate <skill>`, then `pitbox registry check`.
3. Version rule: any SKILL.md behavior change needs a version bump before the registry rebuild (the baseline fingerprint check fails otherwise).

## SOP: harness sync (install)

- Sync one skill: `pitbox sync <skill> --target <harness>`; several: `pitbox sync-all --skills a,b --target <ids>`. Harness ids: `claude-code`, `codex`, `opencode`, `pi`.
- Whole libraries only when members share parent-relative references: sync the bundle root, never a lone member (`pitbox library install <library>`).
- After sync, `pitbox harness audit` must show the skill in every requested harness.

## SOP: deactivation (remove from harnesses)

1. Confirm the skill or library and whether it is a bundle member (removing one member of a synced bundle means re-syncing the bundle without it, or moving the member out first).
2. Remove everywhere: `pitbox deactivate <skill>`; from one harness only: `pitbox deactivate <skill> --harness <harness>`; several: `pitbox deactivate-selected --skills a,b`. Never delete harness folders by hand.
3. Confirm with `pitbox harness audit` and `pitbox registry check`.
4. Commit the state change with Git; the workspace stays the single source of truth.

## SOP: status inspection

- `pitbox status` - workspace view: versions and lifecycle.
- `pitbox registry report` - table of name, version, lifecycle, library and synced targets (`--json` for machines).
- `pitbox harness audit` - what each harness actually holds, including drift.
- `pitbox ops log [n]` - what changed recently.

## Workspace root

Pitbox uses `PITBOX_ROOT` when set; it must be a workspace marked `product: pitbox` in `registry/skills.yaml`. An invalid override fails without falling back. Otherwise search upward for the marker, then try marked `~/pitbox`. Create one with `pitbox init [path]` (default `~/pitbox`).

## Guards

- Never sync a skill whose privacy flags block public sharing without explicit user instruction.
- Never leave a harness copy as the only copy: the workspace is canonical; a harness copy without a workspace source is stale and must be removed with `deactivate` or governed with `pitbox adopt`.
- Never hand-edit `registry/skills.yaml` or `REPO_MAP.md`; regenerate them with `pitbox registry build`.
- Batch renames need version bumps and cross-reference fixes in the same change.

## Completion criteria

A lifecycle operation is done when `pitbox validate` reports 0 errors, `pitbox registry check` passes, `pitbox harness audit` reflects the intended sync state, and Git records the change. Static validation is not behavioral proof; quality claims need a measured comparison with and without the Skill.
