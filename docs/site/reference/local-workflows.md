---
title: Local Workflows CLI
description: Review agent drafts, activate governed candidates, curate private Packs, and run selected-skill batches.
navigation:
  group: Reference
  order: 6
---

# Local workflows

Run these commands in your local checkout as the workspace owner. `--json` returns the standard `{schema_version, ok, command, plan, actions, warnings, errors, data}` envelope. Preview first; copy `data.plan_ref` into `--expect` on execution. A changed scope needs a fresh preview. Approval is a separate human action.

## Bind older single-action commands for a local UI

For Nitro's fixed intent allowlist, add `--require-plan` to both calls. A preview returns `data.plan_ref` (64 lowercase hex characters); the execution must repeat the same command, name, options and target with `--expect PLAN_REF --require-plan --yes --json`. Absence, malformed refs and changed scope fail before the governed write or installer begins. Do not rely on a hash computed in the browser.

```bash
pitbox sync your-skill --target opencode --require-plan --json
pitbox sync your-skill --target opencode --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
pitbox deactivate your-skill --require-plan --json
pitbox deactivate your-skill --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above

pitbox ingest-from ingest/raw/your-skill.skill --require-plan --json
pitbox ingest-from ingest/raw/your-skill.skill --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
pitbox adopt your-skill --require-plan --json
pitbox adopt your-skill --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

`ingest/raw/` is the drop folder behind the UI's Inbox. A fresh workspace does not contain it: the first Inbox upload creates it, or you create it yourself before copying a file in. After staging, Pitbox moves the original to `ingest/processed/` and records the ingest in the private `ingest/ledger.yaml`.

`sync` binds declared targets, source manifest and bundle bytes, requested link mode, destinations, shared targets and observed installed copies. `deactivate` binds the global/`--harness` scope, source bytes and installed copies; the UI-bound path refuses divergent or unverifiable same-name installations. Both recheck under the shared installer lock. `adopt <name>` binds the unique harness source, copyable bytes, member names, registry and destination; execution copies into an isolated snapshot before comparing the ref and staging. `ingest-from` binds normalized source, fetched Git commit and copyable bytes (including archive bytes for ZIP/`.skill`), plan, collision list, registry state, template and ingest preferences. On an approved local file it stages from a checked temporary copy; on a URL it fetches again and rejects a changed commit or tree. It never treats a remote URL as pinned merely because the UI holds a plan ref. A failed multi-unit stage can leave partial units and the error may not contain per-unit actions: inspect the workspace and private ledger before retrying. The locks coordinate cooperating local CLI calls; external edits to live source, queue or harness files, and changes during an upstream installer, are not a filesystem transaction.

## Read a request

```bash
pitbox requests list --json
pitbox requests show req-123 --json
pitbox requests approve req-123 --answers "Reviewed" --require-plan --json
pitbox requests approve req-123 --answers "Reviewed" --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

`requests show` returns `data.request`: the complete draft including `files[]`, `questions[]`, `answers[]`, provenance and status. It accepts only a bounded request ID, reads one regular JSON file (at most 1 MiB) and never returns its local `file` path. This is an **local private read**: never expose the raw CLI output through a remote endpoint. Proposal approval applies its files to the workspace. Lifecycle and sync approvals record a decision and return the exact next command. See [Review requests](../how-to/review-agent-requests.md).

Both `requests approve` and `requests deny` preview `data.plan_ref`. The ref covers **every raw request byte**, decision kind, answers and reason. Execution re-reads the private draft under the local decision lock, rejects a changed or already-decided request, and applies proposal files before recording the decision; other kinds remain record-only. Another process editing request files without this lock can still race it; keep the queue local and do not treat the lock as a distributed transaction.

## Activate an existing candidate

```bash
pitbox activate your-skill --json
pitbox activate your-skill --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

`plan[]` shows the governed `in-progress` source, the `active` destination, bundle members and a source fingerprint. Only a top-level governed unit can move; nested members travel with their bundle root. A successful `actions[]` reports the active members. Activation changes lifecycle without syncing or changing the skill version, metadata, or publication. Plan mismatch, collision and validation failure block the move. Plan a separate installation afterward.

## Curate local Packs

The description is optional. `--description ""` explicitly stores an empty description or clears an existing one; omitting it during update preserves the current description.

```bash
pitbox pack list --json
pitbox pack create your-pack --members your-skill,other-skill --description "My shortlist" --json
pitbox pack create your-pack --members your-skill,other-skill --description "My shortlist" --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
pitbox pack show your-pack --json
pitbox pack update your-pack --members your-skill --json
pitbox pack delete your-pack --json
```

Preview and then execute `update` and `delete` with their own `--expect PLAN_REF --yes` too. `list` returns `data.packs[]` and `data.revision`; `show` returns `data.pack` and `data.revision`. Write previews return `plan[]` with `revision`, `missing_members`, `pack` (except delete), and `plan_ref`; execution returns `actions[]` plus `data.revision`. Pack definitions live in private `registry/packs.yaml`. This file is ignored by default; if you version it, add it **only to a private repository**, never a product export. Missing members remain visible. A standalone Skill or whole Library root may be referenced by several Packs without copying its source. Duplicate names inside a Pack and selecting a bundle root beside its own member are rejected. No Pack command installs, activates or deletes a Skill.

## Selected-skill actions

```bash
pitbox sync-all --skills your-skill,other-skill --target opencode --json
pitbox sync-all --skills your-skill,other-skill --target opencode --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
pitbox sync-all --status <run_id> --json
pitbox sync-all --resume <run_id> --yes --json

pitbox deactivate-selected --skills your-skill,other-skill --json
pitbox deactivate-selected --skills your-skill,other-skill --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
pitbox deactivate-selected --status <run_id> --json
pitbox deactivate-selected --resume <run_id> --yes --json
```

These are explicit named selections, not Pack actions or a frontend loop of single-skill calls. Selected sync requires `--target` on the first run. The `plan[]` exposes destinations, shared targets and skip reasons for sync, and each deinstallation/lifecycle step or `skip_reason` for deactivation. `data.plan_ref` binds the first execution to the preview. `data.run_id` identifies a private local receipt. Sync reports per-batch `actions[]` with `skills`, `applied`, `skipped`, `result` and observed modes; `data.skill_results[]` reports each name/target as completed, already-installed, skipped, failed or not-attempted. Deactivation reports per-skill `actions[]` and `data.skill_results[]` with `name`, `result`, and action details or a reason. Use `--max-batches 1` to pause after one batch/item. Status and resume inspect the receipt; resume rejects changed source/scope instead of assuming rollback. Partial failure is not atomic. The selection cannot include a bundle root and its own member together. Global deactivation removes verified installs before flipping lifecycle; it is different from `deactivate <name> --harness <id>`.

## Troubleshooting

- `invalid request ID`, `unknown request`, or request too large: copy the exact ID from `requests list` and review the private queue file locally; do not use paths as IDs.
- `plan changed` or `--expect missing`: request a new preview, inspect it, then confirm its new `data.plan_ref`.
- `Pack store busy` or `Invalid Pack store`: wait for the other writer or repair the private YAML from your private version history before retrying.
- Install conflict or partial batch: inspect `--status <run_id>`, resolve the conflicting copy, then preview/resume. Do not assume automatic rollback.

Related: [commands](commands.md), [JSON contract](json-contract.md), [sync workflow](../how-to/sync-skills.md), and [troubleshooting](../how-to/troubleshoot.md).
