---
title: Local Workflows CLI
description: Review agent drafts, activate Inbox Skills, curate private Packs, and run selected-skill batches.
navigation:
  group: Reference
  order: 110
---

# Local workflows

Run these commands in your local checkout. `--json` returns the standard `{schema_version, ok, command, plan, actions, warnings, errors, data}` envelope. Preview first; copy `data.plan_ref` into `--expect` on execution. A changed scope needs a fresh preview. Approval is a separate command; Pitbox checks the plan reference, not who runs it.

- [Confirm a previewed change](#confirm-a-previewed-change)
- [Upload and archive limits](#upload-and-archive-limits)
- [Read a request](#read-a-request)
- [Activate an Inbox Skill](#activate-an-inbox-skill)
- [Curate Packs](#curate-local-packs)
- [Selected-skill actions](#selected-skill-actions)
- [Troubleshooting](#troubleshooting)

## Confirm a previewed change

The local UI uses `--require-plan` on single sync, deactivation, ingest, adoption and request decisions. For those commands, add it to both preview and apply. A preview returns `data.plan_ref`, a 64-character lowercase hexadecimal string. Execution repeats the command, name, options and target with `--expect PLAN_REF --require-plan --yes --json`. Missing or malformed references and changed scope block the write. Do not compute a replacement reference in the browser. Activation, Packs and selected batches use their own mandatory plan references without `--require-plan`.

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

`ingest/raw/` is the drop folder behind the UI's Inbox. A fresh workspace does not contain it: the first Inbox upload creates it, or you create it yourself before copying a file in. After importing the Skill into Inbox, Pitbox moves the original to `ingest/processed/` and records the ingest in the private `ingest/ledger.yaml`.

`sync` binds declared targets, source manifest and bundle bytes, requested install mode (always copy in v0.1), destinations, shared targets and observed installed copies. `deactivate` binds the global/`--harness` scope, source bytes and installed copies; the UI-bound path refuses divergent or unverifiable same-name installations. Both recheck under the shared installer lock. `adopt <name>` binds the unique installed source, copyable bytes, member names, registry and destination; execution copies into an isolated snapshot before comparing the ref and copying into Inbox. `ingest-from` binds normalized source, fetched Git commit and copyable bytes (including archive bytes for ZIP/`.skill`), plan, collision list, registry state, template and ingest preferences. On an approved local file it imports from a checked temporary copy; on a URL it fetches again and rejects a changed commit or tree. It never treats a remote URL as pinned merely because the UI holds a plan ref. A failed multi-unit import can leave partial units and the error may not contain per-unit actions: inspect the workspace and private ledger before retrying. The locks coordinate cooperating local CLI calls; external edits to live source, queue or installed files, and changes during an upstream installer, are not a filesystem transaction.

## Upload and archive limits

In [Inbox](../how-to/use-the-local-ui.md#import-links-and-commands), drop or choose one `.zip` or `.skill` file and select **Upload and review**. Both extensions must contain ZIP data for import. Optional [Advanced import choices](../how-to/import-with-a-target-name.md) carry into the review; existing workspace names appear as concrete conflict links. A root rename does not rename members.

- Browser file limit: 10 MiB (10,485,760 bytes); unsupported extensions and larger files are rejected before upload.
- Server upload limit: the entire multipart request must be at most 10,485,760 bytes, including headers/boundaries inside its body. Its single file part is also capped at 10,485,760 bytes. Leave room for this overhead. Existing upload filenames are never overwritten.
- Import extraction limit: at most 2,000 archive entries and 50 MiB (52,428,800 bytes) of extracted file content. Deflate output is bounded during inflation, including when size metadata understates it. The shared CLI extractor separately rejects compressed input over 52,428,800 bytes; UI uploads reach the stricter request limit first.
- Unsafe relative names, parent traversal and absolute paths are refused through the shared bundle path checks. ZIP entries marked as Unix symlinks are refused. Extraction uses a fresh disposable folder before review; uploading alone stores the archive without extracting it.

If a limit or unsafe entry blocks review, reduce or repair the archive and request a fresh preview. No confirmation is available for that failed review. See [Troubleshooting](../how-to/troubleshoot.md) and [Security scan](../guide/security-scan.md) for subsequent import checks; passing archive checks does not establish that Skill instructions are safe.

## Read a request

```bash
pitbox requests list --json
pitbox requests show req-123 --json
pitbox requests approve req-123 --answers "Reviewed" --require-plan --json
pitbox requests approve req-123 --answers "Reviewed" --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

`requests show` returns `data.request`: the complete draft including `files[]`, `questions[]`, `answers[]`, provenance and status. It accepts only a bounded request ID, reads one regular JSON file (at most 1 MiB) and never returns its local `file` path. This is a **local private read**: never expose the raw CLI output through a remote endpoint. Proposal approval applies its files to the workspace. Lifecycle, sync and remove approvals apply the requested change in one reviewed step; an `install-source` approval runs its reviewed install plan. See [Review requests](../how-to/review-agent-requests.md).

Both `requests approve` and `requests deny` preview `data.plan_ref`. The ref covers **every raw request byte**, decision kind, answers and reason. Execution re-reads the private draft under the local decision lock, rejects a changed or already-decided request, and applies proposal files before recording the decision; other kinds apply their reviewed plan in the same step. Another process editing request files without this lock can still race it; keep the queue local and do not treat the lock as a distributed transaction.

## Activate an Inbox Skill

```bash
pitbox activate your-skill --json
pitbox activate your-skill --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

`plan[]` shows the governed `inbox` source, the `active` destination, bundle members and a source fingerprint. Only a top-level governed unit can move; nested members travel with their bundle root. A deactivated root already in `skills/active/` can reactivate in place. A successful `actions[]` reports the active members. Activation changes lifecycle without syncing or changing the Skill version or publication. Plan mismatch, collision and validation failure block the move.

The receipt's `data.note` explains discovery. When one Skill was activated,
the CLI prints a runnable installation preview for each available, compatible
agent folder. JSON returns those commands in `suggestions[]` with
`type: "sync-preview"` and `payload.command`.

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

Preview and then execute `update` and `delete` with their own `--expect PLAN_REF --yes` too. `list` returns `data.packs[]` and `data.revision`; `show` returns `data.pack` and `data.revision`. Write previews return `plan[]` with `revision`, `missing_members`, `pack` (except delete), and `plan_ref`; execution returns `actions[]` plus `data.revision`. Pack definitions live in private `registry/packs.yaml`. This file is ignored by default; if you version it, add it **only to a private repository**, never a product export. Missing members remain visible. A single Skill or a whole Bundle root may be referenced by several Packs without copying its source. Duplicate names inside a Pack and selecting a Bundle root beside its own member are rejected. Install Skills from a published Pack with `pitbox add <owner>/<repo> --install <targets>`.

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

These are explicit named selections, not Pack actions or a frontend loop of single-skill calls. Selected sync requires `--target` on the first run. The `plan[]` exposes destinations, shared targets and skip reasons for sync, and each deinstallation/lifecycle step or `skip_reason` for deactivation. `data.plan_ref` binds the first execution to the preview. `data.run_id` identifies a private local receipt. Sync reports per-batch `actions[]` with `skills`, `applied`, `skipped`, `result` and observed modes; `data.skill_results[]` reports each name/target as completed, already-installed, skipped, failed or not-attempted. Deactivation reports per-skill `actions[]` and `data.skill_results[]` with `name`, `result`, and action details or a reason. Use `--max-batches 1` to pause after one batch/item. Status and resume inspect the receipt; resume rejects changed source/scope instead of assuming rollback. Partial failure is not atomic. The selection cannot include a bundle root and its own member together. Global deactivation removes verified installs before setting `enabled: false` (Off); it is different from `deactivate <name> --harness <id>`.

## Troubleshooting

- `invalid request ID`, `unknown request`, or request too large: copy the exact ID from `requests list` and review the private queue file locally; do not use paths as IDs.
- `plan changed` or `--expect missing`: request a new preview, inspect it, then confirm its new `data.plan_ref`.
- `Pack store busy` or `Invalid Pack store`: wait for the other writer or repair the private YAML from your private version history before retrying.
- Install conflict or partial batch: inspect `--status <run_id>`, resolve the conflicting copy, then preview/resume. Do not assume automatic rollback.

Related: [commands](commands.md), [JSON contract](json-contract.md), [sync workflow](../how-to/sync-skills.md), and [troubleshooting](../how-to/troubleshoot.md).

## Maintainers: concurrency regression coverage

The bounded regression in `tests/workspace-concurrency.test.mjs` uses two synthetic
Skills, one Pack and copies in two temporary agent folders. One proposal writer,
confirmed with a real CLI preview reference, pauses at its actual first canonical
file rename through the normal approval handler. Real CLI search and Pack-show
calls, plus stdio MCP detail, status and search calls, must return controlled Busy
responses during that incomplete write. Pack-list calls only read the unchanged
Pack store and continue returning its original revision and membership.

After the writer completes, fresh CLI and MCP calls must expose the complete
updated Skill and unchanged Pack membership. Checks cover Pack bytes, canonical
names and hashes, all temporary installed bytes, registry validation, one approval
receipt and released locks. This is an isolated correctness regression, not a
mixed-load or performance result. It does not cover external programs that bypass
Pitbox locks, live agents or native execution on other operating systems.
