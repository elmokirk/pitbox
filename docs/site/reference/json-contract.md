---
title: JSON contract
description: The CLI JSON envelope, exit codes, plan references and compatibility rules.
navigation:
  group: Reference
  order: 10
---

# JSON contract

Use CLI JSON envelopes to automate documented commands. The app runs CLI plans with additional local browser protections. MCP uses both CLI-backed tools and shared read functions; its tools have their own result shapes. Check each command's help before scripting it.

## Output detail

| Level | How to select it | What stdout contains |
|---|---|---|
| Brief | `--brief` or `PITBOX_OUTPUT=brief` | One compact JSON line with the outcome, a plan reference if available and counts for findings. |
| Normal | Default, or `PITBOX_OUTPUT=normal` | Text for terminals and existing scripts that read text from a pipe. Long scan sections show counts and a few examples. |
| Verbose | `--verbose` or `PITBOX_OUTPUT=verbose` | A JSON v1 envelope. Scan commands include all severities by default. |

`--json` always selects the existing JSON v1 format and its command-specific defaults. It writes one compact JSON document through a pipe and indents it in a terminal. The local app explicitly passes this flag. Explicit flags override the environment. `--json` has priority over `--verbose`, followed by `--brief`. For compatibility, bare `doctor --verbose` and `adopt --verbose` still use their detailed text output when the environment has no output setting. Add `--json` to those commands for structured details.

Brief output is intended for agents that need to confirm an outcome and decide on the next step. For example, `pitbox status --brief` may return:

```json
{"ok":true,"cmd":"status","did":"Skills: 2: your-skill, another-skill"}
```

Name lists in `did` show three names and say how many they hide (`Skills: 5 (2 off): alpha, beta, delta (off) +2 more`); `(off)` marks Skills that are turned off. A plan that activates Skills with accepted High findings names them: `did: "Planned steps: 12: alpha, beta, delta +1 more; accepting 1 High finding(s): gamma"`.

A preview puts the reference in top-level `plan_ref`. Review the plan before passing that reference as `--yes --expect PLAN_REF`. Success can include `did`, `warn` and `next`. Shortening the output has no effect on scan gates, plan matching or the work performed.

Failures in brief mode have `ok: false`, `code`, `msg`, `hint` and `op`. Run `pitbox ops show <op>` in the same workspace to read the stored JSON v1 envelope, including detailed errors, actions and findings. This command exits successfully when it finds the record, even when the stored result has `ok: false`. Use `pitbox ops log --json` to find recent operation IDs, including successful writes. A workspace must be available and writable to save a detail record. Records exceeding 256 KiB return a bounded diagnostic with omitted counts. See [Troubleshooting](troubleshooting.md#brief-output-and-operation-details) and [Keep your Skill habits](../guide/keep-your-skill-habits.md).

Daily reads preview long Skill lists, tag vocabularies and validation errors at 20 entries. In JSON, `data.omitted` gives the omitted count by list name when a list is shortened. Audit exceptions use `router_violations` and per-target entries in `only`. Overall counts and the saved projections still cover the full workspace.

| Read | How to get more detail |
|---|---|
| `pitbox status --json` | `pitbox status --all --json` lists every governed Skill (name, version, lifecycle, enabled, `source_id`) and validation error. Use its `source_id` with `activate --source`, `sync-all --source` or `remove --source`. |
| `pitbox search <query> --json` | For a match withheld by the scan gate, default `data.results[]` carries only `name` and `state`. Use `--all` to inspect descriptions, include Inbox and retired Skills and expand matching ungoverned installations. Use `--k N` to change the number of ranked results from the default five. |
| `pitbox adopt --json` | `pitbox adopt --verbose --json` lists every discovered installed Skill. `adopt --all` starts the bulk adoption preview. |
| `pitbox harness audit --json` | `pitbox harness audit --all --json` returns the full audit. Use `--skill <name>` to inspect one Skill. |
| `pitbox registry report --json` | `pitbox registry report --all --json` returns the full tag vocabulary. |

When `status` or `harness audit` caps a list, text shows the visible and total
counts, brief output points to `--all`, and JSON records the omitted counts in
`data.omitted`. Use `pitbox provenance list --json` for the full provenance list
when the brief output shows a sample.
| `pitbox doctor --json` | `pitbox doctor --verbose --json` includes passing and informational checks and every validation finding. The default `data.checks` lists warning and failing checks. |

`PITBOX_DEBUG=1` enables [trusted installer debugging](../how-to/check-health.md). Use the flags above to expand a report. For smaller [MCP reads](mcp-tools.md), pass a lower `limit` to `registry_status` or `drift_report`.

## Envelope shape

```json
{
  "schema_version": 1,
  "command": "sync",
  "generated_at": "2026-09-21T14:00:00Z",
  "ok": true,
  "plan": [{"type": "install", "target": "your-skill -> claude-code"}],
  "actions": [],
  "errors": [],
  "warnings": [],
  "suggestions": [],
  "data": {}
}
```

## Field semantics

| Field | Type | Meaning |
|---|---|---|
| `schema_version` | integer, currently `1` | Envelope contract version; present on every envelope, including errors and `--help --json` |
| `command` | string | The invoked command (e.g. `"sync"`, `"ingest-from"`) |
| `generated_at` | ISO 8601 UTC | When the envelope was created |
| `ok` | boolean | `true` iff `errors[]` is empty AND no explicit `ok:false` |
| `plan[]` | `{type, target, detail}` | Planned work on supported preview paths |
| `actions[]` | `{type, target, detail?, result?}` | Work reported after execution |
| `errors[]` | `{code, message, hint?}` | Presence sets `ok=false` in envelope output |
| `warnings[]` | `{type, message, hint?}` | Non-fatal findings (e.g. `collision`, `deprecation`, `drift`) |
| `suggestions[]` | `{type, target, payload}` | Structured data, never prose-only (e.g. rewrite suggestions) |
| `data.invocation` | string[] | Single `sync` preview: executable and argument vector for the installer, or `[]` when no installation is needed. Batch `sync-all` previews put `invocation` on each plan entry. Display for review; do not execute it as a shell string. |
| `data.requested_mode` | string | `sync` and `sync-all`: v0.1 requests `copy`; observed installation modes are verified separately after execution. Older links can still appear in audits. |
| `data` | any | Command-specific payload (search results, audit rows, etc.) |
| `data.next_commands` | string[] when present | Suggested commands: bare status returns three workspace actions or init/adopt guidance with an absolute init path; successful Pack export returns Git and GitHub publication commands to review and run. These commands have not been executed. |

## Operations

`pitbox status --json` returns `data.current_operation` and `data.last_operation`. Each is a record or `null`. During a tracked write, `data.operation_running` is true. Corrupt or unsupported operation files produce an `operation-state-invalid` warning. See the [operations record and examples](operations.md).

## Registry load failures

Each Skill row in `registry/install-status.json` carries `source_id` and `source_label`, the opaque Source key and its display name. Neither contains a local path; older manifests get a derived key. See [Source key](./source-provenance.md#source-key).

`registry report --json` adds `data.load_failures: {total, items, truncated}` and writes the same field into `registry/install-status.json`. Each item is `{name, path, code, message}` for an affected Skill folder. A manifest identity that cannot load falls back to its folder name. `path` is workspace-relative; messages are short summaries without parser excerpts or file contents. Limits are 50 items, 128 characters per name, 512 per path and 200 per message. `total` counts affected folders before truncation. Codes are `invalid-manifest`, `invalid-frontmatter`, `scan-limit` and `validation-failed`.

The report still succeeds when it can observe a partially invalid workspace (`ok: true`, exit 0), with a `skill-load-failures` warning and the failure summary. This is inventory evidence, not a successful validation. Healthy workspaces return `{total: 0, items: [], truncated: false}`. The app displays this summary in Skills and Inbox, and MCP `registry_status` returns it even when its name filter narrows the healthy inventory. See [MCP tools](mcp-tools.md), [Troubleshooting](../how-to/troubleshoot.md#skill-missing-from-the-app) and [Local UI](../how-to/use-the-local-ui.md).

## Edit plans and receipts

`edit --json` returns `plan[0]` with `type: "edit"`, `target`, `file`, `from_version`, `to_version`, unchanged `lifecycle`, `scan` and `diff`. The diff uses the bounded copy-comparison format (`files`, `hunks`, counts and truncation markers). `data.plan_ref` covers current and proposed bundle hashes, the relative file path and any findings override reason. Apply requires `--yes --expect`; `--require-plan` also requires `--json`. Changed bytes invalidate the reference.

Apply returns `actions: [{type: "edit", target: "your-skill", result: "updated"}]` and `data.installed_targets`, alongside the version fields. These targets are a rollout offer, not an installation receipt. A separate reviewed sync updates those targets. `scan-high` includes the proposed scan and diff in `plan`; source bytes remain unchanged. See [Edit](edit.md), [Local UI](../how-to/use-the-local-ui.md) and [Security scan](../guide/security-scan.md).

## Scan data

`inbox --json` identifies withheld findings by `rule`, `severity`, `file`
and `line` with a fixed `note`. The same note appears in scan reports for
prompt-injection findings and any match whose line falls in a hidden comment.

After activating one Skill, `activate` and `activate --status` expose
available installation previews as `suggestions[]` entries of type
`sync-preview`, with the runnable command in `payload.command`.
The receipt's informational sentence is in `data.note`.

Workspace selection and conversion warnings use `workspace-not-default` and
`workspace-upgraded` in the existing `warnings[]` array.

`add --install` previews mark a Skill with unaccepted High findings `will_skip: "scan-high"` on its `stage` item. It gets no `activate` or `install` item, stays in the Inbox, and the apply lists it in `data.items` with `status: "skipped"` and exit `1`. JSON install previews and `--accept-findings` previews carry findings as `{rule, severity, file, line}` without `excerpt`. In brief mode a plan where every Skill is blocked returns `did: "Nothing to apply: N blocked by High findings"`, `skipped` names and `next: "High findings: the owner decides. Show them; the owner runs the preview with --accept-findings in a terminal and ..."` (the brief text addresses the reader; Pitbox checks the terminal, not the person), never a `plan_ref`. Partial results in brief mode carry `done` and `skipped` names, and `next` names the recipe for a skipped High Skill: `pitbox activate <name> --accept-findings`, then `pitbox sync <name> --target <targets>`.

Ingest/add, all adopt forms, update, proposal-approval and sync-request-approval plan items carry `scan: {summary: {high, medium, low}, findings: [{rule, severity, file, line, location?}]}`. JSON and brief output never carry an `excerpt`: Skill text there would reach an agent as instructions. Excerpts appear only in human text mode and in the local UI preview. Paths are relative to the Skill, line `0` describes a whole file, secrets are masked and hidden characters escaped. Bundle items also carry `members: [{name, scan}]`. Sync, `harness sync` plan items include `scan`; batch sync items include `scans: [{name, scan}]`. `scan --json` returns `data.skills: [{name, scan}]` and `data.recorded` after recording hashes. A blocked scan returns the findings in `plan` and writes no receipt.

Preview scan findings use source body line numbers when normalization leaves the body unchanged. Findings in generated frontmatter carry `location: "normalized frontmatter"`; their `line` refers to the normalized header.

Findings also appear as `warnings` with type `scan-finding` and fields `skill`, `rule`, `severity`, `file`, `line` and `location` when set, without `excerpt`. Prompt-injection findings and matches on lines of hidden comments carry a fixed `note` pointing to the file. A Skill without a receipt produces a `scan-missing` warning ("never scanned"); a receipt that no longer matches the current bytes produces a `scan-stale` warning ("changed since its last scan"). Both name the rescan command. For `harness sync`, strict errors apply only to Skills selected for installation or refresh; skipped and unchanged Skills keep their warnings. An activation or installation blocked by High findings returns `scan-high` and exit `1`. Batch apply includes failed items with hints alongside independent results. Strict sync also checks for `scan-missing` and `scan-stale`. Read [Security scan](../guide/security-scan.md) before treating a clean scan as evidence of safety.

## Copy diffs, batch adoption and proposal application

`diff --json` returns the [bounded comparison shape](diff.md) in `data`; `requests show <id> --diff --json` returns it in `data.diff` alongside `data.request`. Old side is workspace, new side is compared/proposed content. Proposal diffs include only proposed paths. `lines_added` and `lines_removed` are numbers or `null` for unknown/binary counts; mtimes are ISO UTC or `null`. `truncated`, `hunks_omitted` and per-file `hunks_truncated` distinguish partial output. Total serialized comparison output is below 512 KiB, with room reserved for the envelope.

`adopt --all` previews `data.plan_ref`, `adoptable`, `skipped: [{name, reason, paths, hint?}]` and `remaining`. Skips include already-governed names, divergent copies, invalid sources and name conflicts. Apply returns `data.adopted`, skipped units and the remaining count, with an action per imported unit. `init --adopt all --json` previews creation and adoption together. Confirmation with `--yes --expect PLAN_REF` uses that combined plan reference. Initialization can succeed while subsequent adoption fails; inspect `data.adopt` and errors. JSON never prompts. See [Select installed sources](adoption-selection.md) for catalog and explicit selection fields.

Proposal approval lists file statuses and the scan of the proposed files in `plan`. Apply adds `data.applied` with target, files, new_skill, lifecycle and installed_copies_older; existing Skills also report version_from/version_to. When installations exist `data.notice` explains that installed copies are older. High findings require `--allow-findings <reason>` even with `--no-strict`; the reason participates in the plan ref and is saved as `data.request.findings_override`. `install-source` approval previews the underlying add/install steps and returns `data.plan_ref` and `data.request`. High findings require a fresh approval preview with `--accept-findings`. Apply returns `data.items` and the decision in `data.request`, including `installed` on success. Other approvals return `data.next_command` for a separate reviewed action. See [Review agent requests](../how-to/review-agent-requests.md).

## Sources, removal and Pack publishing

`activate --source` and `sync-all --source` previews carry the same `data.plan_ref` and batch receipt fields as named selections; the reference binds the Source's member list, so a changed Source returns `plan-stale`. `activate --clean-inbox --json` adds `data.sources`, with `source_id`, `source_label`, `eligible` and `blocked` for each Source it touches.

`remove --json` previews `plan[]` items of type `uninstall`, `delete-folder` and `pack-update`, and `data` with `plan_ref`, `selection`, `skills`, `folders`, `packs: [{name, dropped, empty}]` and `history`. An emptied Pack adds a `pack-empty` warning. Apply adds `data.items` (one `succeeded` or `failed` item per selected root) and, for more than one selected root, `data.run_id`. See [Remove a Skill](../how-to/remove-a-skill.md).

`pack publish --json` previews `data` with `pack`, `id`, `host`, `repo`, `visibility` (`private` or `public`), `url`, `mode` (`create` or `push`), `tree_sha256`, `changed`, `changes`, `members` (each `copied` or `referenced`), `files` and `plan_ref`. `plan_ref` is `null` when nothing changed or errors block the publish. Apply adds `commit` and `published: {host, repo, visibility, commit, at}`. No token is read or returned. See [Publish a Pack](../how-to/publish-a-pack.md).

## Schema version and compatibility

Every envelope starts with `schema_version` (an integer, currently `1`). Check it before you read anything else:

```js
const env=JSON.parse(stdout);
if(env.schema_version!==1)throw new Error(`unsupported Pitbox JSON contract ${env.schema_version}`);
```

From v0.1.0 onward, the published contract evolves through additive changes. A new field is optional and has a documented default. New commands, flags, routes, tools and error codes preserve the meaning of existing ones. Consumers should handle unknown optional fields and error codes while checking `schema_version` before reading the envelope.

Removing or renaming a field, changing its type or meaning, making an optional value required, or removing a command, flag, route or tool breaks compatibility. Record the change and the steps existing consumers need to take under `Breaking` in the [changelog](../../../CHANGELOG.md). Get the maintainer's sign-off before shipping. Change `schema_version` when the envelope itself breaks. From 1.0 onward, a breaking change also requires a major version.

The same release rule applies to the published workspace layout, generated workspace files, lifecycle and provenance, MCP tools, settings, install targets, plugin identifiers and UI deep links. See [Commands](./commands.md), [MCP tools](./mcp-tools.md) and [Local workflows](./local-workflows.md).

## Exit codes

| Exit code | Meaning |
|---|---|
| `0` | The command completed. Valid previews without `--yes` also exit `0`. Inspect skips and warnings before treating the intended task as complete. |
| `1` | Argument or validation error, blocked plan, stale `--expect`, failed action or an audit failure policy. Read `errors[]` and command-specific findings. `trigger-audit --fail-on-conflicts` can exit 1 with `ok: true` because conflicts are report findings. |
| `1` (cancelled) | A cancelled batch update, sync or activation reports `data.cancelled: true` and marks unattempted items `not-run`. Completed items are retained. |

Under `--json`, failures still print one envelope on stdout; nothing else is mixed in.

## plan_ref flow

Mutations follow plan/confirm on every surface:

1. Preview: run the command with `--json`, adding `--require-plan` only where that command supports it. No canonical Skill or installation is changed. Source acquisition and temporary preparation can still occur. The plan is in `plan[]`; commands that bind execution to the preview return `data.plan_ref`, 64 lowercase hex characters.
2. Review: the plan is shown for approval. Pitbox checks the plan reference, not who approves; for an agent with a shell the gate is the agent host's permission prompt ([trust model](../guide/trust-model.md)).
3. Execute: repeat the same command, name, options and target with `--expect PLAN_REF --yes --json` (plus `--require-plan` if the preview used it). The result is in `actions[]`.

If the scope changed between preview and execution (source bytes, request, installed copies, selection), the command fails with `ok: false` and exit `1` before it writes anything. Request a fresh preview. See [local workflows](./local-workflows.md) for the commands that use this flow.

Some commands use different confirmation rules. Creation-only `init`, `settings set` and `connect` do not return a reusable plan reference. `scan` records a private receipt without a confirmation step; full audit and registry report commands write generated observations. Check the command reference before adding confirmation flags.

## Restore steps, history and confirmation records

**Restore steps.** A command that deletes or replaces Skill bytes returns `data.restore[]`, for a batch `data.items[].restore[]`. Each entry is `{origin, backup, command}` or `{origin, commit, command}`; `command` is a complete `pitbox restore <backup>` or `git -C <workspace> ...` line, and the text output prints the same command. Brief output carries the first three commands as `restore` and the total as `restore_count`. `remove` adds `data.history[]` (`{folder, commit}`) when a Git commit holds the folder byte for byte. See [Restore a backup](../how-to/restore-a-backup.md).

**History.** With `preferences.history.auto_commit`, a write command makes one commit with the bytes it wrote on paths that had no uncommitted changes before it. History warnings (on stderr in text mode):

- `history-not-committed`: the run applied but made no commit because it touched files with uncommitted changes. `paths[]` names the files, and `message` identifies any index flags that hid their changes. `commands[]` contains inspection steps and, when the checks pass, `git add` and `git commit` for this run. `commits[]` lists exactly the files those steps commit. See [Workspace history](../guide/workspace-history.md).
- `history-left-out`: `paths[]` names the changes left out and any foreign Skill files holding up generated files. `commands[]` can offer scoped status or commands to compare and print a generated file from the Git index. `hint` explains how to keep that version. `commits[]` is empty.
- `commit-index-stale`: the commit was made but the index update failed. `paths[]` names its paths. `commands[]` can offer scoped status. `history-index-repaired` reports a later repair with `paths[]`, and `kept[]` for entries you added to the index afterwards. `history-detached-head` reports a commit on no branch.
- `skill-env-file`: `paths[]` of `.env` files in the Skill (also from `sync`, `sync-all` and `project install`).

After any of these, brief `next` is `pitbox ops show <op>`. See [Workspace history](../guide/workspace-history.md).

**Confirmation channel.** Each line of `registry/operations.jsonl` carries `via`: `terminal`, `ui`, `non-interactive` or `request-approval`. A run that inherits a parent's confirmation adds `inherited: true`; a change that applies an agent request, and the approval itself, add `request_id`. `ops clear` leaves one line with `cleared`. These fields are records of a channel, never of identity; see the [trust model](../guide/trust-model.md).

**High findings.** Without an interactive confirmation, a decision on High findings fails with `owner-confirmation-required`; its `hint` carries the command to run in a terminal and nothing is written.

**One-command add.** `add <source> --install <target> --yes` applies in one command only for exactly one clean Skill. Otherwise it writes nothing and fails with `one-step-refused` (reason in `data.reason`, preview in `data`) or with the refusal's own code, for example `all-collided` for a name conflict.

**Requests.** After `requests approve`, a request file reads `status`, `completed` and `result`. The result is `applied`, `already-active` for a completed activation recorded after the fact, or `partial` with the applied part under `partial`. Proposal approval adds `data.applied`. MCP `request_status` reports the same `result`. Applied lifecycle steps also contribute their warnings and history suggestions to the approval receipt.

**Drift.** `drift.direction` is `diverged` for equal versions with changed content; `behind` and `ahead` mean version differences. `drift.content_changed: true` marks a version difference whose bytes also differ. `harness audit` reports per Skill `folders {installed, total}` (the printed agent folders with a usable copy for a declared agent, plus those in state `missing`; the text column `In N of M folders` reads it), `coverage {installed, total}` per storage group as in 0.1.0, and `storage_groups[].load_estimate {skills, description_chars}` per agent folder. `project status` items carry `state` (content) and `workspace_state` (`active`, `off`, `retired`, `removed`).

**Brief envelope.** Besides `did`, `warn` and `next`, a brief line can carry `note`, including a review command with `--json --verbose` for Medium and Low findings. When High findings block an install or activation and Pitbox can quote the owner's command, `owner_command` gives the exact terminal preview command. An activation preview with `--accept-findings` gives the High count and rule IDs in `did`. `next` carries a runnable command line or an explanation with the next step.

## Stability tiers

Every top-level command has a tier, shown in `pitbox --help` and in `pitbox --help --json` under `data.tiers`.

| Tier | Commands | Promise |
|---|---|---|
| `stable` | `init`, `ingest-from`, `add`, `remove`, `restore`, `validate`, `sync`, `status`, `doctor`, `connect`, `diff`, `harness`, `update` | Documented flags, exit codes and JSON fields follow the release compatibility rule above. `pitbox --help` lists these; `pitbox help all` lists every command. |
| `advanced` | Other commands, including `deactivate`, `registry`, `search` | Published routes and flags follow the same release compatibility rule. Check the command reference for documented `data` fields. |
| `experimental` | No public commands in this tier | See the individual feature's documentation for its compatibility guarantees. |

The envelope fields are shared across tiers. Published `data` fields follow the compatibility rule wherever the reference documents them as part of the contract.

## Supported behavior and limits

1. `sync --json` and `sync-all --json` provide a plan without `--yes` and actions when executed with `--yes`. `sync-all` execution adds `data.run_id`, `data.pending`, and `data.paused` when `--max-batches N` intentionally stops early; `sync-all --status <run-id> --json` reads the private receipt. Incomplete non-interactive `sync` calls return an error envelope instead of prompting.
2. `update <skill> --from <source> --json` previews a material change without applying it and returns `data.plan_ref`; `workspace-newer` or `content-diverged` warnings require `--yes --expect PLAN_REF` to apply. Snapshot restore (`update <skill> --restore-snapshot --json`) also returns `data.plan_ref`, bound to the selected snapshot id and both file trees; non-interactive restore requires `--yes --expect PLAN_REF`. Successful execution reports an action. `requests approve|deny|dedupe`, `settings set`, `metadata-sync`, `registry build` and `ops clear` also have plan/result envelopes. Some commands still need contract work; consult the command reference before scripting them.
3. A `--json` flag on one command is not evidence that another command supports it. Check [commands](./commands.md) and that command's help.
4. Envelope timestamps and data read from the workspace can vary between calls.
5. Local UI callers of single `sync`, `deactivate`, `ingest-from`, named `adopt`, and `requests approve|deny` use `--require-plan`: preview `data.plan_ref`, then execute with `--expect PLAN_REF --require-plan --yes --json`. A changed source/request/installation scope produces a failed envelope rather than a successful action. See [local workflows](./local-workflows.md) for remaining concurrency limits.

## Usage patterns

### Preview before execute

```bash
pitbox sync your-skill --target claude-code --json
# inspect plan and errors before executing
pitbox sync your-skill --target claude-code --yes --json
# inspect actions and errors
```

### Machine consumption

```bash
pitbox search "marketing" --json | node -e "
  let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{
    const env=JSON.parse(d);
    if(env.ok) env.data.results.forEach(r=>console.log(r.name, r.score));
  });
"
```

### MCP tool parity

MCP `tools/call` returns JSON text in `content[].text`. Each tool's payload has its own fields, such as `queued` and `request_id` for proposals or `skills` for agent visibility. Parse the tool result by tool name rather than assuming the CLI envelope.

## Error reporting

Inspect `ok` and `errors[]` for the command you invoked. CLI validation and argument failures use `code: "failed"` with a specific message; batch operations use item-specific codes. There is no universal error-code vocabulary across CLI and MCP tools.

| Code | Meaning |
|---|---|
| `failed` | CLI argument, validation, or install failure; read `message` |
| `invalid-subpath` | GitHub URL subPath contains traversal segments |
| `all-collided` | Every unit collided; nothing staged |
| `strict-collision` | `--strict` mode: abort on any collision |
| `sync-batch-failed` | One source/target batch failed; inspect the batch receipt |
| `clone-failed` | An upstream repository could not be fetched during batch update |
| `no-copied-skills` | A Pack has no included Skills; add an own Skill or use licensed `--copy-external`. Suppressed when member blockers already explain the failure. |
| `nested-external` | An inseparable nested external Skill needs explicit `--copy-external` and its own LICENSE |
| `invalid-reference` | External source lacks a supported GitHub repository URL or full pinned commit; archives, other URLs and external local paths cannot export |
| `publish-blocked` | A member or required dependency failed the publication/privacy audit; review the named blocker and eligibility command |
| `scan-high` | Activation and installation block unaccepted High findings. Strict intake, update, scan and sync-request approval apply their own review checks. Proposal application always blocks high findings unless --allow-findings records a reason. Pack export always blocks high findings unless its existing reviewed Skill override applies; generated-file findings cannot be overridden. |
| `scan-missing` | Strict sync-family command blocked because the Skill has no scan receipt yet ("never scanned"); review, run `pitbox scan <skill>`, then preview again. |
| `scan-limit` | A per-Skill file count over 1001 regular files, directory depth 8 exceeded, or `SKILL.md` over 1 MiB. The error names the Skill and a POSIX relative path. `scan --all` continues with other Skills, records their scans, removes over-limit receipts and exits 1; split this Skill, then rerun `pitbox scan <skill>`. |
| `scan-stale` | Strict sync-family command blocked because the Skill changed since its last scan; review, run `pitbox scan <skill>`, then preview again. |
| `license-required` | An external copy needs a root LICENSE file |
| `unsafe-bundle` | A bundle or generated file could not be safely and fully inspected |
| `missing-member` | A Pack member is absent or ambiguous |
| `pack-drift` | A generated Pack path differs, is missing or is unexpected under `skills/`; text line endings are normalized |

## Related pages

- [Commands](./commands.md) for per-command flags.
- [Local workflows](./local-workflows.md) for the `--require-plan` and `--expect` flow.
- [MCP tools](./mcp-tools.md) for tool return shapes.
- [Core concepts](../guide/core-concepts.md) for registry ownership.


## Install target state

Sync previews and `harness audit` add `data.install_targets`: five entries with `id`, `label`, `destination`, `config_dir`, `available`, and `visible_to`. IDs are `claude-code`, `agents`, `pi`, `opencode`, `cursor`. Own-folder targets become available when the config directory exists, before the Skills subfolder exists. `--target codex` resolves to `agents` and prints an explanatory note. `--target grok-build` resolves to `cursor`.

Audit retains all existing fields and schema versions. Each Skill adds `targets`, keyed by all five IDs, with `kind` (`copy`, `junction`, `missing`, `broken`, `invalid`), `drift` (existing drift object or null), and `visible_to` (target IDs). Existing `present`, `kind`, `installed`, `drift`, `coverage`, and `storage_groups` keep their shared-folder meanings; read `targets` for own-folder state. Own folders no longer appear as legacy paths.

A `double-visibility` warning means an agent will see both shared and own-folder copies. Native own-folder copies have an empty installer `invocation`. Replacement plans use `type: replace-divergent`, `diff: {added, removed, changed, counts: {added, removed, changed}}`, and a relative `backup_dir` template. File lists include every ordinary file, including managed metadata. Exact installed and workspace fingerprints are included in the diff. `--replace-divergent` works in text or JSON mode; apply requires a matching `--expect`. Installed and source bytes and topology bind the approval.

`deactivate-selected --harness target1,target2` preserves lifecycle, records `harness` in the existing private receipt for resume, and includes the individual `plan_ref` in each selected Skill's plan. Status adds `completed`. Omit `--harness` for global deactivation.

See [install folders](../how-to/install-targets.md), [sync](../how-to/sync-skills.md), and [agents](./harnesses.md).
