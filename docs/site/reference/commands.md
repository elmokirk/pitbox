---
title: Commands Reference
description: Pitbox command families with flags and output limitations.
navigation:
  group: Reference
  order: 0
---

# Commands Reference

Named adoption groups byte-identical installed copies into one candidate, including copies in different agent folders. Different copies still require `pitbox adopt --path <folder>` after review. See [Create a workspace](../getting-started/create-a-workspace.md), [Compare copies](./diff.md) and [Skill lifecycle](../guide/skill-lifecycle.md).

> Use `pitbox --help` for common flows. JSON envelopes and confirmation behavior vary by command family.
Every command has a stability tier (`stable`, `advanced` or `experimental`). In `pitbox --help`, non-advanced tiers prefix the description with `Stable:` or `Experimental:`; unmarked commands are advanced. See [JSON contract: stability tiers](./json-contract.md#stability-tiers) for what each tier promises.
Known options are checked against the selected command. A flag from another command cannot be silently ignored on a mutation path; conflicting scopes such as `update <name> --all` fail before doing work.

Text reviews end with a `Next:` apply command carrying the reviewed `--expect`
reference. Ordinary paths, spaces, apostrophes, Unicode and quoted separators
such as `&`, `;` and parentheses work in PowerShell, cmd.exe and Git Bash.
On Windows, arguments containing expansion-sensitive characters (`$`, backticks,
`%`, `!`), double quotes, line breaks, doubled backslashes or a trailing backslash
produce **Apply command unavailable on Windows** instead of a `Next:` command.
The text preview applies nothing and does not prompt for confirmation. This is
a command-rendering limitation, including when Pitbox runs under Git Bash on
Windows; it does not reject otherwise valid input paths or descriptions.
JSON previews and explicit application through caller-controlled argument arrays
remain available. For example, in a Node script use
`spawnSync(process.execPath, [cliPath, ...args, '--json'], {shell: false, encoding: 'utf8'})`,
where `cliPath` points to `scripts/skillctl.mjs` and `args` contains the original
command arguments as separate strings. Review the returned JSON's `data.plan_ref`,
then repeat with `--yes`, `--expect`, and that reference as separate array entries.
Keep the workspace environment and original arguments unchanged; do not join the
array into a shell command. POSIX systems retain Bash-compatible literal quoting
for complex values. This is not universal path support: normal input validation
still applies. Do not remove quoting or the plan reference. If source content changes
after review, get a fresh preview before applying. See
[Troubleshooting](../how-to/troubleshoot.md) and the
[JSON contract](./json-contract.md) for automation using argument arrays.
For `legacy-layout`, see [Workspace error codes](./troubleshooting.md#legacy-workspace-layout-legacy-layout).

Bare `pitbox` shows governed Skill, distinct existing skill-folder and pending-request counts plus three next commands. Shared folders count once. Without a workspace it prints an absolute, quoted path for `pitbox init` and explains `pitbox adopt`. `pitbox --json` returns the same summary in `data`, with `skill_folders` for the folder count.

## Read-only

The local app's **Bring installed Skills** dialog uses the
[catalog and explicit-source contract](adoption-selection.md#select-sources-in-the-app).
It previews the selection with `--strict --require-plan --json` and confirms the
same IDs with `--expect`. Changing selection requires a fresh preview.

| Command | What it does |
|---|---|
| `validate [--json]` | Registry schema check (0 errors = gate). JSON: envelope with errors/warnings |
| `status [--json]` | All governed skills with version and lifecycle; JSON includes the `inbox` lifecycle value. If validation fails, text ends with `N Skills have errors; run pitbox validate` (`1 Skill has errors` for one) (each affected Skill counts once) |
| `doctor [--check-updates] [--json]` | [Read-only health checks](../how-to/check-health.md): workspace, registry freshness, six target folders, MCP handshake, UI build, ignore coverage, backup/log size and private Packs. Offline by default; `--check-updates` opts into npm latest; update Pitbox when behind |
| `registry report [--json]` | Full registry matrix with canonical author and SKILL.md description (writes `registry/install-status.json`) |
| `registry check [--json]` | Are projections current? (skills.yaml + REPO_MAP.md) |
| `harness audit [--skill <name>] [--json]` | Per-agent install matrix + content/version drift + physical target coverage + router guarantee; the shared agents group counts once (writes a local projection). With `--skill <name>`, reads only that Skill and never writes a snapshot |
| `search <query> [--k N] [--all] [--library L] [--layer X] [--json]` | BM25 lexical ranking of Skill name, description, labels and Library; default top 5 active Skills, installed-ungoverned hits separate. No agent-context trimming or semantic model. |
| `duplicate-audit [--json]` | Exact normalized Skill-content candidates and separate shared-source review groups; read-only |
| `trigger-audit [active\|all] [--top N] [--min-score X] [--library L] [--category C] [--json] [--fail-on-conflicts]` | Description overlap, repeated-text and findability hints, plus rewrite suggestions; active scope by default |
| `requests list [--json] [--ttl N]` | Approval queue (pending / stale / duplicates) |
| `requests show <id> --json` | Local complete draft, including files, questions, answers and provenance |
| `pack list\|show [name] --json` | Local private Pack definitions and missing members |
| `settings show [--json]` | Read the raw global settings. See [Settings](settings.md). |
| `settings show --effective [--project-dir <dir>] [--json]` | Resolve effective values, sources and warnings. Use `--project-dir` to select a project explicitly. |
| `provenance list [--json]` | List local provenance. |
| `scan <skill\|--all> [--strict\|--no-strict] [--json]` | With zero high findings, text explains that medium and low findings are for review before listing them; `--json` retains all finding details |
| `adopt [--json]` | List Skills installed in agents and whether each is already governed |
| `ops log [n] [--json]` | Audit trail of all mutations |
| `library list [--json]` | Category summary |

## Mutating

| Command | What it does | Requires |
|---|---|---|
| `init [path] [--json]` | Create a workspace in a new or empty folder: skills category folders, generated `registry/skills.yaml` and `REPO_MAP.md`, settings, `.gitignore`, the example `pitbox` Skill and `git init`. Never writes into an agent. Without a path, defaults to `~/pitbox` (editable in a terminal). With `--json` and no `--yes`, returns a preview without writing. Non-interactive text mode prints the plan and requires `--yes` to apply. An existing workspace is reported unchanged; other non-empty folders are refused. See [Create a workspace](../getting-started/create-a-workspace.md) | confirm or `--yes` |
| `ingest-from <npx-command\|url\|owner-repo\|path\|zip> [--skill <name>] [--rename <name>] [--category <category>] [--strict] [--json]` | Import a Skill into Inbox; `owner/repo/skill` selects the same Skill as `--skill` (also `-s`), conflicting selections are refused and deeper paths need a GitHub tree URL; `--rename` sets the name for a single Skill; `--category` chooses its workspace storage category (otherwise inferred from the name, falling back to `knowledge`). Invalid root or member frontmatter blocks import with a per-unit error. Local UI mode adds `--require-plan --expect PLAN_REF` | `--yes` to import |
| `add <source> [--skill <name>] [--rename <name>] [--category <category>] [--install <targets\|default>] [--strict] [--json]` | Imports into Inbox with the same guards as `ingest-from`. In a terminal, offers activation and the existing sync target picker after import (default yes). JSON and non-terminal calls leave the Skill in Inbox unless `--install` is supplied. A comma-separated target list or `default` is required; the latter uses enabled workspace targets. One plan covers import, activation and sync. Success names the workspace root and agent folders. `-s` aliases `--skill` | `--yes --expect PLAN_REF` after review |
| `pack export <name> --repo <owner>/<name> --out <dir> [--license <file>] [--owner <name>] [--copy-external] [--allow-findings <reason>] [--check] [--json]` | Generate a standalone Pack with one inline Claude marketplace. External Skills stay pinned references by default; copied bundles pass publication, scan, license and leak checks. `--check` compares without writing. See [Publish a Pack](../how-to/publish-a-pack.md) | `--yes --expect PLAN_REF` to write an empty outside target |
| `adopt --path <dir> [--json]` | Adopt local skill folders and `.skill` archives inside a folder; text previews print a ready command with `--yes --expect` and post-adopt maintenance hints include `--yes` | `--yes` |
| `adopt <installed-name> [--json]` | Preview a unique installed Skill and copy it into inbox governance, leaving the installed source untouched; text prints a ready confirmation command; UI mode binds source bytes | confirm or `--yes` |
| `update <skill> [--from X] [--bump patch\|minor\|major] [--no-sync] [--check] [--json]` | Preview the source path, added/changed/removed file lists and version bump without writing. `--no-sync` leaves installed copies unchanged after applying; sync them separately after review. Installed copies warn with `workspace-newer` when workspace freshness is established, or `direction-unknown` when the installed copy cannot be shown to be newer (including missing or equal versions). Both warnings include a text SKILL.md diff capped at 40 lines, followed by `... N more lines` when truncated. Multiple divergent installed copies require explicit source review; recovery from an installed copy permits reviewed local workspace edits, while other sources retain the uncommitted-change guard | either warning: `--yes --expect PLAN_REF`; otherwise confirm / `--yes`, with optional `--expect PLAN_REF` |
| `update <skill> --restore-snapshot [--force] [--json]` | Preview the latest snapshot. JSON returns `data.plan_ref` bound to the snapshot identity, snapshot tree and current Skill tree, including the current root and member manifests. Text prints a ready confirmation command. Any supplied `--expect` is checked before writes. `--force` permits dirty workspace content; it does not bypass the reference check | non-interactive: `--yes --expect PLAN_REF`; interactive: confirm |
| `update --all [--no-sync] [--check] [--json] [--allow-findings reason]` | Text previews fetch and check sources, then offer one final `Next:` command when changes apply. `--check --json` returns the checked `data.plan_ref`; JSON without `--check` only lists sources. Apply rechecks the batch and continues with eligible Skills. High findings block the affected Skill unless explicitly allowed with a review reason on both check and apply. `--no-sync` leaves installed copies for later review | `--yes --expect PLAN_REF` from the checked preview |
| `deactivate <skill> [--harness <id>] [--json]` | Global: verified deinstall, then set `enabled: false` (Off). Separate `--harness`: temporary unsync with lifecycle unchanged; shared destinations fail. Selected divergent copies are refused with paths and safe next steps; UI mode also binds approval to full installed copies | confirm or `--yes` |
| `activate <skill> [--json]` | Preview/activate a governed inbox unit, moving its bundle members without installation, or reactivate a deactivated root in place while retaining active nested members; text previews print a ready command with the actual `--yes --expect` reference | `--expect PLAN_REF --yes` |
| `activate <name...> [--json]` | Preview activation for several named Skills. The batch receipt lists each Skill's outcome. If another operation holds the workspace lock, wait for it to finish and retry the reviewed command. | `--yes --expect PLAN_REF` |
| `activate --library <id> [--json]` | Preview all Inbox bundle roots in one Library. Confirm the plan to activate them without installing them. | `--yes --expect PLAN_REF` |
| `pack create\|update\|delete <name> [--members a,b] [--description text] [--json]` | Curate private, explicit members only; missing members remain visible | `--expect PLAN_REF --yes` |
| `sync [skill] [--target <id,...>] [--json]` | In a TTY choose skills and targets with Space; in scripts both are required. Text previews print a ready confirmation command with `--yes --expect`; divergent installs show both paths and safe next steps. `--replace-divergent` lists every changed file and backs up ordinary copies before replacement; apply requires matching `--expect`. Targets include `agents`, `claude-code` and available own folders `pi`, `opencode`, `cursor`, `github-copilot`; `codex` aliases `agents`. UI mode requires `--require-plan --expect PLAN_REF`. The reference covers each target's copy files and the root and member manifests, even in folders a target skips. Apply returns `plan-stale` when the reference changes. For Claude Code installs through the external installer, changing only an excluded cache file preserves the reference. Full-source scan checks still apply. | confirm / `--yes` |
| `sync-all [--target <id,...>] [--max-batches N] [--json]` | Plan and batch active portable Skills; an optional limit pauses safely after N batches | confirm / `--yes` |
| `sync-all --status <run-id>` / `--resume <run-id>` | Inspect local receipt or retry incomplete batches | resume: confirm / `--yes` |
| `sync-all --skills a,b --target <id,...> [--json]` | Only the selected eligible Skills, with a bounded plan and local receipt | `--expect PLAN_REF --yes` initially |
| `deactivate-selected --skills a,b [--harness target1,target2] [--json]` / `--status <run-id>` / `--resume <run-id>` | Plan global deactivation per selected Skill, or remove only `--harness` folders with lifecycle unchanged, with partial-result receipt and resume | `--expect PLAN_REF --yes` initially |
| `harness sync [--align a,b] [--skill N] [--strict\|--no-strict] [--json]` | Preview and align agent sets, skipping newer, invalid and legacy-only copies. Strict scan blocks appear in the item results while eligible Skills remain in the plan | confirm or `--yes --expect PLAN_REF` |
| `metadata-sync <skill\|--all> [--json]` | Mirror metadata to SKILL.md frontmatter. `--all` skips malformed frontmatter, reports each file and YAML reason, updates good Skills and exits non-zero if any were skipped. UTF-8 BOM is accepted. | confirm or `--yes` |
| `registry build [--with-libraries] [--json]` | Preview projection PLAN lines and a final runnable `Next:`; redirected preview exits 0 without writes. Regeneration is atomic and locked | confirm or `--yes`; the preview's `--expect PLAN_REF` rejects changed source state |
| `provenance set <skill\|--all\|--library L\|--group P> [--layer L] [--labels a,b] [--custom k=v] [--publication private\|eligible\|published] [--json]` | Validate one explicit scope and all values; stage YAML updates with rollback on failure; publication changes require a reviewed JSON preview; `--json` is optional on the confirming call | publication: `--yes --expect PLAN_REF`; other fields: confirm or `--yes` |
| `provenance set --labels-map '{"example-a":["Design"],"example-b":["design"]}' --json` | [Edit tags](../how-to/edit-tags.md): per-Skill labels, at most 500 Skills per plan and 20 tags per Skill; NFC normalization and case-insensitive workspace spelling | Review, then `--yes --expect PLAN_REF` |
| `settings set <key> <value> [--scope global\|project\|local] [--project-dir <dir>] [--yes] [--expect PLAN_REF] [--json]` | Preview a supported setting change. Global is the default scope. Project and local scope support the two [integration settings](settings.md#integration). Use `--project-dir` to select the project for those writes. | Confirm in a terminal, or use `--yes`. With `--yes`, project and local writes require the preview's `data.plan_ref` as `--expect`. |
| `requests approve <id> [--answers a,b] [--reason X] [--allow-findings <reason>] [--json]` | Preview the decision. Proposal approval applies reviewed, scanned files before recording it: new Skills go to Inbox, existing Skills keep their lifecycle. High findings block unless reviewed with `--allow-findings <reason>`. Lifecycle/sync approval records a decision only; review and run the action separately. See [Review agent requests](../how-to/review-agent-requests.md) | confirm or `--yes`; apply the preview's `--expect PLAN_REF` |
| `requests deny <id> [--answers a,b] [--reason X] [--json]` | Preview and record denial without writing Skill files | confirm or `--yes`; apply the preview's `--expect PLAN_REF` |
| `requests dedupe [--json]` | Preview and deny true duplicates or stale requests | confirm or `--yes` |
| `library install <library> [--strict\|--no-strict] [--json]` | Install missing members only. Matching copies are no-ops, and the text summary counts verified destinations in this run. Copies that need review are listed separately. | confirm or `--yes` |
| `connect <claude-code\|codex\|opencode> [--project] [--plugin] [--json]` | Claude Code: inspect the existing entry, then register through its CLI in user scope; `--project` selects project `.mcp.json`. Without Claude on PATH, print the add command. Other clients merge config files with backups. OpenCode `--plugin` creates the [native plugin](../how-to/install-plugins.md) under the XDG config folder instead. Identical entries are a no-op; conflicts block | `--yes` |
| `ops clear [--json]` | Preview or truncate the local audit trail | confirm or `--yes` |

Global deactivation sets `enabled: false` after removing verified agent copies. Source files stay under `skills/active/`, with `lifecycle: active`. Target-specific removal preserves both settings.

## Search and description audits

```bash
pitbox search "review code" --k 10 --json
pitbox search "review code" --all --json
pitbox trigger-audit active --top 20 --min-score 0.1 --json
pitbox trigger-audit all --top 0 --json
pitbox duplicate-audit --json
```

Search ranks names, descriptions, labels and Library names. Every query word must occur in those fields. Exact names, name prefixes and matching labels receive boosts. `--all` includes Skills in Inbox and Retired; without it, search returns active Skills only. Installed copies outside the workspace appear separately as adoption hints, not governed search results. Search reads metadata, not full bundle text, and uses no semantic model.

`trigger-audit` reviews descriptions and trigger words. It returns `summary`, `conflicts`, `polluted`, `findability` and `suggestions` under `data`. The default is the top 50 pairs with a minimum overlap score of 0.1; `--top 0` removes the pair cap. Text output displays only the first 15 conflicts, so use JSON for the full selected report. `--fail-on-conflicts` exits 1 when the report contains conflicts, even though its JSON envelope has no command errors. These scores are text heuristics, not measured agent invocation accuracy. The command changes no Skill files.

Troubleshooting: no search results can mean the Skill is in Inbox, the query has an unmatched word, or the description lacks the task vocabulary. Try `--all`, fewer words or the exact name. `trigger-audit` with no Skills in scope fails; choose `all` to include Skills in Inbox. Compare full instructions before acting on overlaps or duplicate candidates; neither audit merges or deletes content. See [Duplicate audit](duplicate-audit.md), [Edit a Skill](edit.md) and [Troubleshooting](../how-to/troubleshoot.md).


### Add and install in one run

```bash
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable
```

Review the import plan, accept **Activate and install now?**, then choose folders with the existing sync picker. Declining leaves the Skill in the private Inbox and prints the activate and sync commands for later. `--yes` without `--install` leaves the Skill in Inbox.

Use `--install claude-code,agents` or `--install default` for a combined plan. In scripts, preview with `--json`, then apply the same command with `--yes --expect` using that preview's `data.plan_ref`; see the copy-pasteable [Quickstart](../getting-started/quickstart.md). Source bytes, workspace and destination scope are bound to the plan. Changed plans require a fresh preview. All existing scan gates, including `--strict`, still apply.

**Troubleshooting:** `--install` requires a value. Unknown targets fail with the valid ids. A strict scan failure prevents installation. An install failure can leave the Skill active: inspect `pitbox status`, resolve the reported error and retry `pitbox sync <name>`. See [Install targets](../how-to/install-targets.md) and [Sync Skills](../how-to/sync-skills.md).

## Reviewed maintenance example

<!-- e2e:maintenance -->
```bash
pitbox doctor --json
pitbox provenance set pitbox --labels review --json
pitbox provenance set pitbox --labels review --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
pitbox registry report --json
pitbox harness audit --json
pitbox update --all --check --json
pitbox update --all --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
pitbox status --json
```

Replace each `PLAN_REF` with `data.plan_ref` from its immediately preceding
preview or check. The tag command changes the bundled example Skill. The generated
`registry/install-status.json` exposes `updated` and `updated_by`, shown as **Updated** and **Updated by**
in the UI. Tags appear in `tag_vocabulary`. Audit reports `in_sync`,
`older_copy`, `differs`, `changed`, `broken`, `invalid`, `missing`,
`not_installed` or `foreign` for each target. An active Skill still declaring a
removed target is `missing`; a Skill in Inbox without a copy is `not_installed`.
Batch checks fetch recorded GitHub sources. With no such sources, they report
that there is nothing to update; stop there.

See [installation states](../guide/installation-states.md), [change history](../guide/change-history.md) and [tags](../how-to/edit-tags.md) for labels and next steps.

## Security scan

`pitbox scan <skill|--all> [--strict|--no-strict] [--json]` prints findings and records only private content hashes, with no confirmation or installation. It does not change canonical Skill files.

`ingest-from`/`add`, both `adopt` forms, `update` (including checked batch sources), `sync`, `sync-all`, `harness sync`, `library install` and `requests approve` scan before applying. Their plans carry per-Skill findings. All accept `--strict` and `--no-strict`; the fallback is `preferences.scan.strict` (false). Activation and installation block unaccepted High findings. Strict sync also blocks missing or changed scan receipts. Mixed `sync-all` and `harness sync` previews list blocked Skills in `data.items` and provide a `data.plan_ref` for eligible Skills. Apply with `--yes --expect PLAN_REF` and check the receipt for each outcome. Use `pitbox scan your-skill` after reviewing a hand edit, then preview sync again. `add` and `adopt` accept `--accept-findings` for a reviewed Inbox import. Proposal approval applies reviewed files to the workspace; high findings block even without strict mode unless you supply `--allow-findings <reason>`. Lifecycle and sync-request approval record decisions only. Sync-request approval previews the current target Skill scan and honours strict receipt checks; its plan reference also covers the Skill content hash.

See [Security scan](../guide/security-scan.md) for rules and limits. Pack export retains its separate mandatory scan and reviewed `--allow-findings <reason>` policy.

## JSON contract

For the documented `sync --json` path:

```bash
# Preview
pitbox sync your-skill --target claude-code --json
# inspect the plan and errors

# Execute
pitbox sync your-skill --target claude-code --yes --json
# inspect actions and errors
```

Rules:
- `sync --json` and `sync-all --json` have envelopes with `ok`, `errors`, `plan`, and `actions`.
- `sync` without a skill or target needs an interactive terminal; `--json` and non-TTY input never prompt.
- Other commands in this table may use interactive confirmation or text output. Do not assume universal `--yes` or `--json` support.
- `requests approve <id>` applies proposal files after review. Lifecycle and sync requests record approval and name the separate next command.
- For the local UI, use `--require-plan` on `sync`, `deactivate`, `ingest-from`, named `adopt`, and `requests approve|deny`. Their JSON preview returns `data.plan_ref`; execution needs the same flags and `--expect PLAN_REF --yes --json`. Legacy owner CLI calls without this opt-in retain their previous confirmation behavior. See [local workflows](./local-workflows.md).

`adopt --path <dir> --json` includes `data.plan_ref`; a plain preview without a terminal ends with `add --yes --expect PLAN_REF`. Repeat the command with those flags to bind approval to the reviewed source and registry. A changed plan is refused.

Path adoption discovers and scans an isolated copy of the selected folder, including companion files and `.skill` archives. After confirmation, it acquires the workspace write lock, reloads the registry and checks a fresh source copy against the reviewed plan. Only the retained, reviewed snapshot is copied into Inbox. This check also applies to terminal confirmation without `--expect`; installed source files stay untouched.

To choose one of several different installed copies, preview its specific folder, then use the returned `data.plan_ref`:

```bash
pitbox adopt --path /path/to/your-skill --require-plan --json
# replace PLAN_REF with the value printed above
pitbox adopt --path /path/to/your-skill --require-plan --expect PLAN_REF --yes --json
```

If the source, manifest template or registry changes during review, adoption refuses before it copies Skills into Inbox or writes ledger entries or scan receipts. Request a fresh preview and review the new plan. Links and junctions in the selected source are refused; choose a regular folder copy instead. See [Troubleshooting](../how-to/troubleshoot.md#ingest--adopt) for other adoption failures.

## Related pages

- [JSON contract](./json-contract.md) for the envelope, exit codes, `schema_version` and stability tiers.
- [Batch update](./update-all.md) for one-clone-per-repo checks and recovery.
- [MCP tools](./mcp-tools.md) for the local agent interface.
- [Settings](./settings.md) for configuration.
- [Troubleshooting](../how-to/troubleshoot.md) for failures.
- [Sync skills](../how-to/sync-skills.md) for selection, batching and mode inspection.
- [Local workflows](./local-workflows.md) for request detail, activation, Packs and selected batches.
- [Authors and duplicate audit](./duplicate-audit.md) for evidence and manual review.

## Copy review and batch onboarding

- [`adopt --all --catalog --json` and `--sources ID_A,ID_B`](adoption-selection.md)
  expose early root/member conflicts and import the reviewed subset into Inbox;
  selected apply requires the preview's `--expect` reference.

- [`pitbox diff <name> --target <target>` or `--path <folder>`](diff.md) compares copies read-only.
- [`pitbox adopt --all` and `init --adopt all|none`](../getting-started/create-a-workspace.md#bring-installed-skills-into-the-workspace) import installed Skills in reviewed batches.
- [`requests show <id> --diff` and `requests approve <id> --allow-findings <reason>`](../how-to/review-agent-requests.md) review and apply agent proposals.

New Skills brought in with `ingest-from`, `add` or any `adopt` form require a non-empty text `description` in SKILL.md, including bundle members. Add a short sentence describing when to use the Skill and request a fresh preview. Existing Skills without a description produce a warning from `pitbox validate`; that warning alone does not invalidate the workspace.

Selecting a name with `--skill` collapses byte-identical source copies before applying `--rename`. If any copied file differs, choose one of the listed source folders or its GitHub folder URL. The selected Skill still has the usual file limit.

`pack update` compares the proposed member set and description with the current Pack. Reordering members or repeating the same fields returns an unchanged reason with no `Next:` command, store write or operation receipt. A changed member set or description retains the usual reviewed apply.

Adoption catalogs (`pitbox adopt --all --catalog --json`) classify copies by content, ignoring line endings and timestamps for conflicts. See [Adoption selection](adoption-selection.md) for additive version 1 fields and selection rules.

## Reading scan findings

Scan, adopt, ingest-from (and add), update, sync, sync-all, `harness sync`,
library install and pack export show high findings by default. Use
`--severity medium` for medium and high, or `--severity low` for every finding.
`--sort severity|name|path` controls stable ordering (default severity, then name).
The summary counts every level and explicitly identifies hidden findings.

```sh
pitbox scan --all --severity medium --sort name
pitbox scan your-skill --severity low --json
```

JSON retains its existing structure and adds `suppressed: {medium, low}` and
`severity_filter` at the envelope level; finding arrays contain only visible
levels. Scan summaries still count all levels. Display filters never change
strict blocking, content hash receipts or reviewed plan references. Receipts
store content hashes, not finding excerpts. Plain output is used outside a
terminal and when `NO_COLOR` is set.

Troubleshooting: an unknown severity or sort exits with an error. Choose one of
the values above. A hidden medium finding still affects the content hash; rescan
after changing its file. Activation and installation continue to require explicit acceptance for current High findings.

See [Commands](../reference/commands.md), [JSON contract](../reference/json-contract.md)
and [Troubleshooting](../how-to/troubleshoot.md).


In the local UI, scan review starts with High findings. Medium and Low findings remain behind a counted Show control. The severity selector remembers your choice for the browser session; CLI flags do not change this preference.
