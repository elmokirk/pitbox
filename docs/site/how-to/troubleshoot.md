---
title: Troubleshooting
description: "Known issues and fixes"
navigation:
  group: How-To
  order: 170
---

# Troubleshooting

Start with the problem you see:

- [Installation](#install--setup)
- [Workspace data could not load](#workspace-data-could-not-load)
- [Missing Skills](#skill-missing-from-the-app)
- [Changed copies](#own-folder-targets-and-changed-copies)
- [Connections](#mcp)
- [Blocked plans](#local-ui-action-recovery)
- [Project installs](#project-install-is-refused)
- [Import and adoption](#ingest--adopt)
- [Security scan](#security-scan)
- [Privacy in diagnostic output](#privacy-in-diagnostic-output)

## Project install is refused

`pitbox project install` or `remove` stops with `targets-required`, `project-dir-invalid`, `unsupported-target`, `unsafe-path`, `skip-differs` or `plan-stale`. Nothing was written. Causes and fixes are in [Project install is refused](../reference/troubleshooting.md#project-install-is-refused).

## Privacy in diagnostic output

- **CLI.** Local terminal errors show absolute paths when you need them to find a file or repair an installation. Diagnostics redact secrets, URL credentials, and untrusted inputs such as an invalid `--from` value. Check locally visible paths before sharing terminal output.
- **MCP.** Tool output redacts local paths and credentials, including paths inside percent-encoded URL values and credentials in named fields. Local paths in custom field names are redacted too.
- **Local UI.** Paths appear in designated location fields and tooltips. Unexpected errors show a fixed recovery message and a reference code. Error responses omit the request URL and request data. Search can show the query you entered.

## Skill missing from the app

If a hand edit breaks `skill.yaml` or the frontmatter in `SKILL.md`, or either file exceeds the 1 MiB read limit, the Skill may disappear from the normal inventory. The Skills page and Inbox show **N Skills could not be loaded**, with each affected name and a short reason. Use its information button for the workspace-relative folder. Healthy Skills remain available; this warning is not an installation result.

Run `pitbox validate` in your workspace for details, fix the named file, then use **Refresh** (or **Refresh inbox**). The warning clears after the repaired files pass validation. The banner lists at most 50 affected Skills; use validation for the full list. `pitbox registry report --json` and MCP `registry_status` expose the same bounded `load_failures` summary without file contents.

See [Local UI](use-the-local-ui.md), [JSON contract](../reference/json-contract.md) and [MCP tools](../reference/mcp-tools.md).

In **Bring installed Skills**, an incomplete catalog blocks review. A name
conflict can be resolved by excluding one whole bundle; a workspace collision
requires keeping the existing Skill or choosing another valid source. A strict
scan block stays visible in the review and cannot be bypassed in this dialog.

**Outcome unknown** means no complete adoption receipt arrived, for example after
a timeout. Refresh inventory and inspect the Skills in Inbox before another
review. Do not assume success, failure or rollback, and do not repeat Apply from
an old plan. Reloading the catalog discards old selection and source IDs. See
[selected adoption](../reference/adoption-selection.md#select-sources-in-the-app).

For an adoption catalog with `complete: false`, repair the reported discovery or
registry error before retrying. For root/member name conflicts, exclude whole
conflicting units and review a fresh [explicit source selection](../reference/adoption-selection.md).
An unavailable source ID or changed plan needs a new catalog and preview; no
adoption happened when the CLI refuses before writing to Inbox.

If another Pitbox action is running, wait for it to finish, then preview and confirm a fresh plan. Do not delete an active lock. The same wait-and-retry rule applies to searches and read-only checks.

## Workspace data could not load

The app shows the affected data, the reason, a recovery step and a stable error code. Updates, intake, Inbox review and installation controls are unavailable while their workspace data cannot load. Navigation and **Retry** are still available. For `legacy-layout`, run `pitbox validate` in the workspace to identify the affected folders or manifests, then follow the [layout repair steps](../reference/troubleshooting.md#legacy-workspace-layout-legacy-layout). For `workspace-busy`, wait for the current operation to finish. For `lock-io`, check workspace lock directory access. For `stale-bundle`, retry the read or start a fresh preview if you were reviewing changes. Choose **Retry** after resolving the issue.

**Bring installed Skills** keeps the last complete catalog visible while checking for changes. Wait for **Refreshing installed Skills** to finish before making a selection. If refresh needs attention, resolve the displayed issue and choose **Retry**. See [Adoption selection](../reference/adoption-selection.md) and [Use the local UI](use-the-local-ui.md).

## Install / Setup

| Error | Cause | Fix |
|---|---|---|
| `No Pitbox workspace found in this directory, its parents, the default workspace or ~/pitbox` (JSON error code `no-workspace`; the MCP server returns it as the tool-call error) | The command needs a workspace root, but no valid `PITBOX_ROOT`, marked parent folder, default workspace or marked `~/pitbox` was found. The marker is `product: pitbox` in `registry/skills.yaml`. The CLI never uses its own package folder as a workspace, and it writes nothing when it stops here. | Run `pitbox init <workspace path>` once: on an existing workspace it changes no Skills and makes it the default, so the CLI and your agents find it from any folder. `pitbox init [path]` also creates a new workspace. `PITBOX_ROOT` still overrides the default. `help` and `version` work anywhere. For an MCP client, set `PITBOX_ROOT` in the server entry: `pitbox connect <client>` registers the package's MCP server with your workspace in `PITBOX_ROOT`. If an older `pitbox` entry exists, connect reports a conflict and changes nothing; remove the old entry, then run connect again. A workspace without its own `registry/harnesses.yaml` or `libraries.yaml` uses the package defaults; a copy in the workspace takes precedence. |
| `PITBOX_ROOT=<path> is not a Pitbox workspace` | An explicit override has no `product: pitbox` marker | Correct or unset `PITBOX_ROOT`, or run `pitbox init <path>` in a new or empty folder. The CLI, MCP and UI never fall back from an invalid override. |
| `<path> is not empty` at `init` | The folder has files and is not a Pitbox workspace; `init` never mixes a workspace into existing files | Choose a new or empty folder. An existing workspace is reported as `already a workspace` and left unchanged. |
| `init` warns `git-unavailable` | Git is not installed or not on `PATH`; the workspace was created without `.git` | Install Git, then run `git init` inside the workspace. |
| `pitbox` is not recognized in PowerShell | `package.json` declares the binary, but no global shim was installed or npm's prefix is absent from `PATH` | Run `npm i -g @pitbox/cli`, inspect `Get-Command pitbox -All` and `npm prefix -g`; open a new terminal if `PATH` changed. |
| `pitbox` shows another version | A pnpm/npm shim earlier on `PATH` points to another checkout | Inspect `Get-Command pitbox -All` and the first shim's target; reinstall with `npm i -g @pitbox/cli` and open a new terminal. |
| PowerShell blocks `pitbox.ps1` | Script execution policy rejects the npm shim | Use `pitbox.cmd` from the same npm prefix or adjust your PowerShell policy explicitly. |
| `Apply command unavailable on Windows` and no `Next:` command | An argument needs quoting that is not portable across PowerShell, cmd.exe and Git Bash; the text preview applies nothing | Use the original arguments in a caller-controlled argument array with `shell: false` to request `--json`. Review `data.plan_ref`, then pass `--yes --expect` and that reference as separate arguments. See [command rendering limitations and Node example](../reference/commands.md). Ordinary spaces, apostrophes and Unicode remain supported in generated commands. |
| `Unknown option --...` | Misspelled or unsupported flag; the CLI rejects it before any mutation | Run `pitbox <command> --help` to see supported flags. |
| `--... is not supported by <command>` | A valid flag was used on the wrong command | Check the command-specific help rather than assuming a flag is shared across commands. |
| An old installation is a link | v0.1 uses copies | Inspect `pitbox harness audit` and review the current sync plan. |
| `Node/npm CLI not found` on Windows | Node installation does not expose npm's JavaScript entrypoint next to Node | Set `PITBOX_DEBUG=1` and `PITBOX_NPM_CLI_DIR` to npm's `bin` directory; the CLI runs JS directly without a Windows shell |
| Local UI will not start or shows `CLI unavailable` | UI dependencies are missing, Node.js is too old, or the checkout's CLI cannot run | For an installed release, check Node 22.20+, run `pitbox doctor` inside your workspace and reinstall the reviewed package if its UI build is missing. Contributors can follow `CONTRIBUTING.md` for source builds. |
| UI returns `Local access only` / `Same-origin request required` | Request is not from the same loopback origin | Open `http://127.0.0.1:3690/` locally (or the configured port); do not use a network hostname or a remote browser. |
| UI registry/audit says projection unavailable or stale | The CLI failed to produce a fresh report, or the projection changed during refresh | Use the view's Refresh control after checking the CLI with `pitbox registry report --json` or `pitbox harness audit --json` from the checkout. Do not treat an older snapshot as success. |
| Installations show `Checking installations…`, `Refreshing`, or `Previous result` | The installation check is pending; a previous observation may remain visible | Wait for the check to finish. Previous results are not current verification. `Unknown / unchecked` is distinct from a verified `Not installed` result. |
| Installation check shows `Temporarily unavailable` or `Check failed` | Another Pitbox process holds the workspace lock, or the check failed | Let the other operation finish, then use Refresh to retry the check. Do not repeat confirmed changes merely to refresh their display. Locks and receipts remain authoritative. |
| UI rejects an upload or shows `Duplicate upload. This file is already uploaded.` | Only one ZIP/`.skill` file up to 10 MiB is allowed; upload cannot replace an existing raw item | Choose a valid smaller file, or review the existing raw item before selecting a different filename. Folder drop and arbitrary local paths are not supported. |
| UI shows `CLI timed out`, `CLI output limit exceeded`, or `Request size limit exceeded` | The local server bounds CLI time/output and request size | Check the current state/receipt before retrying; split a large selection or inspect an oversized draft locally using the CLI. |
| `Another Pitbox action is running` | Another workspace write or registry build holds the workspace lock | Nothing was written. Wait for it to finish and retry. If no Pitbox command is running, retry after five minutes; a live process keeps its lock. |
| `Cannot find package 'yaml'` | Dependencies not installed | Reinstall the package with `npm i -g @pitbox/cli` |

## Installation verification after changes

After a change, wait for **Installations verified**. If verification fails, keep the receipt and choose Refresh. Do not repeat the change just to refresh its display. After terminal edits, refresh Skills or Installations.

See [Use the local UI](use-the-local-ui.md),
[Installation states](../guide/installation-states.md), and
[CLI reference](../reference/commands.md) for the related workflows.

## Plugins cannot find the Pitbox CLI

The Claude Code and Codex launchers look for a global npm install through
`npm root -g`. With Volta, pnpm or Bun, set `PITBOX_PACKAGE` in the agent's environment
to the actual Pitbox package folder, not its executable or your workspace:

- Volta: `volta which pitbox` locates the actual executable behind the shim.
  Resolve its package location and choose the folder containing `package.json`
  and `scripts/mcp-server.mjs`.
- pnpm: `pnpm root -g` prints the global modules folder. Inspect its `pitbox`
  subfolder and resolve any link to the actual package folder.
- Bun: `bun pm bin -g` prints the global executable folder. Follow the `pitbox`
  executable's link or launcher to its package and choose the folder containing
  `package.json` and `scripts/mcp-server.mjs`; the bin folder itself is not the package.

Restart the agent after setting `PITBOX_PACKAGE`. If the package moved, follow
[Upgrade Pitbox](upgrade.md) to refresh integrations.

## MCP

| Error | Cause | Fix |
|---|---|---|
| `agent must be a kebab-case name` / invalid request ID | A request used a path or name outside the bounded kebab-case contract | Use a kebab-case agent ID and the returned opaque request ID unchanged. |
| `questions[] must contain ... {q} objects` | A proposal supplied strings or oversized questions | Send `questions: [{q: "What should the owner decide?"}]` (up to 20 entries). |
| `Proposal SKILL.md description must be a non-empty string` | The proposed Skill has no usable description in its frontmatter | Add a non-empty string `description` inside `SKILL.md`; the request's description is separate. Invalid submissions consume no quota. |
| `Proposal SKILL.md: invalid SKILL.md frontmatter` | Missing delimiters or malformed YAML | Fix the reported syntax, then submit again. Approval checks the same rules before writing any files. |
| `file limit (1001) exceeded` while importing a multi-Skill source | The combined bundle exceeds the bounded per-Skill file limit | Select one Skill with `pitbox add <owner>/<repo> --skill <name>` or use its GitHub folder URL. Keep the limit; preview the narrower source again before applying. |
| `rate limit` | Per-label cap (default 5/day) or global cap (default 20/day) reached | Wait until the next UTC day; the owner may adjust `preferences.propose.rate_limit_per_agent` or `preferences.propose.rate_limit_global`. Agent labels are not authenticated. |
| `pending proposal cap` | 50 unresolved proposal files already exist | Review pending drafts with `pitbox requests list` and `show`, then approve or deny them. |
| `Another Pitbox process is recovering a stale lock` | Another process is recovering a dead writer, or recovery itself was interrupted | Retry shortly. If it persists, verify that no Pitbox process is running and that the named `.lock.recovery` file is older than one minute before removing only that recovery file. Never remove an active writer lock. |
| `Could not acquire the Pitbox action lock` | The workspace lock folder or file could not be accessed | Check workspace access and permissions, then retry. Nothing changed; this error does not claim another writer is running. |
| `proposal queue busy` | Another local client is adding a proposal | Retry shortly; the shared lock prevents concurrent calls from exceeding the caps. |
| `request too large` at MCP | One stdin line exceeded 1 MiB | Send a smaller JSON-RPC message. That line is discarded; the session continues serving later lines. |
| `registry-unreachable` with `doctor --check-updates` | The explicit npm lookup failed | Retry when online; plain `pitbox doctor` checks locally without contacting npm. |
| `Another Pitbox action is running` | Another workspace write or registry build holds the workspace lock | Nothing was written. Wait for it to finish and retry. If no Pitbox command is running, retry after five minutes; a live process keeps its lock. |
| `Invalid workspace Skill` in Compare, scoped audit or CLI diff | The selected governed Skill has missing or malformed metadata, invalid fields, or inconsistent mirrored fields in SKILL.md | Repair the selected Skill's `skill.yaml` and SKILL.md, run `pitbox validate`, then retry Compare or the same CLI command. Do not adopt an installed copy to bypass a broken governed Skill. |
| Container cannot connect to host MCP | Stdio starts a subprocess in the client's own environment | Use a container-accessible checkout for local stdio. See [connect agents](./connect-agents.md). |
| Approved request does not install a skill | Approving a lifecycle or sync request records the decision; the owner then runs the action | Run the request's printed next command after review, or open its follow-up review in the Inbox. |
| `invalid request ID` / `request exceeds local detail limit` | Invalid ID or oversized private draft | Use an exact ID from `requests list`; review an oversized draft locally, not via an unrestricted browser response. |
| `Pack plan changed` / `Pack store busy` | Concurrent edit or another Pack writer | Preview again after the other operation finishes; use its fresh `data.plan_ref`. |
| `ingest-from` rejects changed Git commit or local archive | The source differs from the reviewed preview | Inspect the fresh source and its new preview; approval never authorizes arbitrary re-fetched content. If a multi-unit import partially failed, inspect Inbox and ledger before retrying. |
| `Activation plan changed` / `Active destination already exists` | The Skill changed after the preview or an active directory occupies the destination | Read the fresh preview and resolve the destination collision before confirming. |

## Sync / Deactivate

| Error | Cause | Fix |
|---|---|---|
| Install preview says a Skill is Off | The Skill or part of its bundle is disabled | Run `pitbox activate your-skill` using the name in the hint, review the activation plan, then preview sync again. |
| Existing `_disabled-` directory or broken link blocks deactivation | An old install needs inspection; the CLI will not delete it blindly | Check `harness audit --json`, inspect that path and resolve it deliberately before retrying. |
| `outside its declared targets` at deactivation | A same-name copy belongs to an agent the Skill does not target | Inspect ownership and adopt or remove that independent installation separately; the CLI preserves it. |
| Target-specific removal says `shares` | Four agents share one directory | Preview `pitbox deactivate <name> --harness agents` for the group, or `pitbox deactivate <name>` for all targets. |
| `sync failed (1)` | The installer failed; captured stderr is shown once with terminal control sequences removed | Fix the reported cause and inspect the destination before reviewing a fresh sync. JSON keeps the cause in `errors[]`. If a divergent partial copy remains, use the reviewed replacement flow below. |
| `plan-stale` right after a preview, nothing changed | The apply used other options than the preview, for example the preview had `--accept-findings` and the apply did not. A `plan_ref` binds the options too. | Apply with exactly the options of the preview, or preview again. |
| `plan-stale` after confirming an installation | The install destination changed after review or during copying | Check the destination and review a fresh `pitbox sync your-skill` plan. If update already changed the workspace Skill, sync it directly. If restoration failed, inspect the preserved backup before retrying. |
| `add --install` fails after activation and the destination is missing | Import and activation succeeded, but the installer failed before creating the target | Keep the active source; do not repeat `add`. Run `pitbox status`, then review `pitbox sync your-skill --target agents --require-plan --json` and apply with its fresh `--expect PLAN_REF --yes`. See [recovery](./sync-skills.md#recover-after-a-failed-add-installation). |
| Failed new installation leaves a partial folder; ordinary sync shows `skip` / `install-conflict` | The installer copied only part of the bundle, such as `SKILL.md` without a required reference. With no previous installation, there was no backup to restore. A successful preview exit does not mean sync installed it; applying the ordinary plan refuses the conflict. | Inspect the partial files and preserve needed local changes. Preview `pitbox sync your-skill --target agents --replace-divergent --require-plan --json`, review `plan[].diff` and `backup_dir`, then repeat those options with `--yes --expect` and this replacement preview's own `data.plan_ref`. Never reuse the add or ordinary sync plan. Apply backs up the partial copy; check `data.backups` and the complete repaired bundle. See [the replacement steps](./sync-skills.md#recover-after-a-failed-add-installation). |
| `Target required` | Non-interactive `sync` needs an explicit target | Add `--target opencode`, or run `pitbox sync` in a TTY to choose |
| `only active Skills can be installed` | The named Skill is in Inbox or Retired | For a Skill in Inbox, review `pitbox activate <name>`, apply the plan, then sync again. For a Retired Skill, choose a Skill that is Active and enabled. |
| `only portable Skills can be installed` | The Skill declares a `runtime_scope` other than `portable`, so it is not meant to leave this workspace | Check whether it depends on workspace paths. If not, set `runtime_scope: portable` in its `skill.yaml` and sync again. |
| `is a ... not a Skill` | The record is a Bundle or another artifact type | Install the Bundle root or its nested Skills instead; see [Commands](../reference/commands.md). |
| `No known install directory` | The target has no verifiable installation path | Configure target verification before syncing; no installer starts. |
| Obsolete link setting | v0.1 always uses `--copy` | Remove `preferences.sync.link_kind`; doctor reports it as ignored. |
| `legacy-only` in the installation audit | An agent-specific folder has a Skill, but its current universal installation is absent | Review that copy for newer changes, then move or delete the named legacy Skill folder yourself and repeat the displayed sync command. |
| `content-diverged` or `copy differs` | An installed reference, script, or SKILL.md differs from the registry bundle | Compare the whole installed directory with the source; update or reconcile it explicitly before re-syncing. |
| `did not match their complete installable bundles` | The installer exited successfully but omitted or changed bundled files | Inspect the installed directory and batch receipt, resolve the incomplete copy, then resume the run. |
| `did not match its complete installable bundle` right after a successful install while a legacy folder exists | The legacy folder only aliases the managed destination (junction or symlink, such as `~/.opencode` to `~/.agents`), so its files were counted as a second copy | Legacy locations whose real path equals, or lies inside, a managed destination are ignored as aliases of the same storage. Update Pitbox and preview again; a real separate legacy copy still needs the manual review below. |
| `library-conflicts` during install | One or more members already have different, invalid or legacy-only copies | Read `warnings[]` and inspect each existing copy; safe missing members may already have installed. |
| `Unknown batch ID` | The local checkout has no matching receipt | Run `pitbox sync-all --json` for a new plan or use a run ID from this checkout. |
| `--max-batches requires a positive whole number` | The requested execution bound is missing or invalid | Pass an integer such as `--max-batches 1`; inspect the run ID before resuming. |
| `Batch plan changed` | Skill source, version, targets, or requested install mode differ from the saved run | Review a fresh preview and start a new `sync-all` run. |
| `Another sync-all run is active` | Another run in this workspace holds the install lock | Let it finish, then retry your run; a crashed writer's lock can be recovered after five minutes. An old lock held by a live process is not stolen. |
| `Selected sync plan changed` / `Deactivation plan changed` | Scope, source, target or install state changed since preview | Re-run preview, review its changed steps, then supply the new `--expect` value. Inspect the old receipt before a new run. |
| `Plan changed or --expect missing` with `--require-plan` | The request, source, installed copy, registry, target, answers or input changed; or approval omitted the preview ref | Get a fresh `--json --require-plan` preview. Do not retry a stale ref or substitute a browser-generated hash. |
| `unverifiable or divergent same-name installs` in UI deactivation | A manual or modified installation cannot be attributed to the current governed bundle | Review its contents and ownership before deactivating. It is not removed by the protected UI path. |
| `Selection overlaps a bundle root` | A root and its nested member are selected together | Select the bundle root once, or select members without the root. |
| `unknown-target` for `github-copilot` | GitHub Copilot is no longer a Pitbox target in v0.1.0 | Copies in `~/.copilot/skills` stay in place. Delete them by hand if you no longer need them. |
| `shared-destination` | A requested removal shares real storage | Preview `pitbox deactivate <name> --harness agents`, or global `pitbox deactivate <name>`. |
| `Unknown or reserved setting` | The key has no current runtime effect or is misspelled | Check the [settings reference](../reference/settings.md); reserved fields stay unchanged. |

## Own-folder targets and changed copies

If an own-folder target is unavailable, complete that agent's normal config setup first. Pitbox offers `pi`, `opencode` and `cursor` (alias `grok-build`, shown as Grok Build) when their config folder exists and creates the Skills subfolder on install. General agents remains `agents`; Codex has no separate global folder.

A divergent selected copy blocks ordinary sync and removal. Compare the copies before choosing a version. To keep workspace content, preview `pitbox sync your-skill --target pi --replace-divergent`, review its file lists and workspace-local backup path, then repeat with `--yes --expect PLAN_REF`. Links, oversized trees, and backup paths escaping the workspace are refused. Read [choose install folders](./install-targets.md) for bounds and [JSON contract](../reference/json-contract.md) for approval fields.

## Ingest / Adopt

| Error | Cause | Fix |
|---|---|---|
| `Collision: skill name "x" already exists` | Name already governed | Import can copy the other units into Inbox. Rename the conflicting unit, for example with its Source name as prefix |
| `refusing to ingest: staging destination is inside the source` | Self-copy DoS guard | Ingest the parent directory or a copy |
| `refusing: path is inside the workspace` (adopt --path) | Junction into workspace | Use an external path |
| `invalid subPath (traversal)` | `..` segments in URL | Remove traversal segments |
| `unsupported npx flag` | Ingest only accepts known `skills add` flags | Pass a GitHub source or skills.sh detail URL, with `--skill <name>` when needed |
| `No valid SKILL.md or .skill archives found` | Folder has no valid skill contents | Check the archive and its SKILL.md; `adopt --path` includes `.skill` archives |
| `Multiple independent installations named ...` | Several agents contain different source directories for the same name | Inspect each and choose the intended source with `adopt --path <specific-folder> --json`; none is selected silently. |

## Registry / Conflicts

| Error | Cause | Fix |
|---|---|---|
| `invalid library <x>` | The legacy `library` field must be `null` or a real Bundle root | Set `library: null` (a category is not a Bundle) |
| `duplicate <name>` at validate | Partially imported directory (old bug) | Delete the dir + `pitbox registry build --yes` |
| `Choose exactly one provenance scope` | A name and `--all`/`--library`/`--group` were combined | Select one scope and inspect `provenance set ... --json` before applying. |
| `behavior changed without version bump` | SKILL.md changed without version bump | `pitbox update <skill> --bump patch` or manually bump `version:` in `skill.yaml` + SKILL.md |
| `registry check` fails after updating Pitbox | The registry hashes became line-ending neutral (fingerprint version 4). `validate` skips older fingerprints, so it does not report this | Run `pitbox registry build --yes` once to migrate the registry |
| `live backup preserved at` during update | Installing and then restoring a prepared replacement both failed | Stop further updates. Preserve that backup and inspect the live path before manually recovering the old tree; do not delete the backup. |
| Update snapshots use more local disk | Automatic snapshot pruning is disabled to protect recovery points | Review `private/updates/` yourself before removing old copies; no command deletes them on your behalf. |
| `Cannot safely copy a linked file` | An update or recovery source contains a symlink that would otherwise be dropped | Resolve the link explicitly before retrying; the live Skill is left intact. |
| Update decision required | A non-interactive update reached a conflict without approval | Preview with `update <name> --json`; run in a terminal to choose or pass `--yes` to accept the printed recommendation. |
| `Harness-copy replacement requires --expect` | A `workspace-newer` or `direction-unknown` warning requires approval of the reviewed replacement | Review both paths and the short SKILL.md diff, then run the printed `--yes --expect` command. Missing or equal installed versions cannot prove freshness. |
| `Snapshot restore requires --expect` / `Plan changed or --expect missing` | Restore approval is absent or differs from the selected snapshot or current Skill tree | Preview `update <name> --restore-snapshot --json` again and use its `data.plan_ref` with `--yes --expect`. Keep any reviewed `--force` or scan flags; `--force` never bypasses a reference mismatch. |
| `schema mirror mismatch` | `metadata.pitbox_schema_version` in SKILL.md differs from `schema_version` in skill.yaml or is missing | Run `pitbox metadata-sync <skill> --yes` |
| `legacy Pitbox metadata keys` | SKILL.md still uses older Pitbox metadata keys | Preview with `pitbox metadata-sync --all`, then run `pitbox metadata-sync --all --yes` once |
| Trigger-audit finds many conflicts | Descriptions share task words; broad or repeated descriptions can raise overlap | Read `data.conflicts` and `data.suggestions` in `--json` output. Compare complete instructions before editing; overlap is not a measured agent error. |
| Duplicate audit flags a shared source | Several Skills come from the same upstream repository/ref | Treat it as a source grouping, not proof of duplicate content; compare each Skill before any lifecycle change. |
| Duplicate audit reports `unscanned` | A linked or unreadable reference cannot be compared without following it | Review the affected Skill locally; absence from exact candidates does not clear it. |
| MCP drift returns `stale: true`, `harness-audit-missing` or `harness-audit-incompatible` | The installation snapshot can be old, absent or based on an older list of agents | Run `pitbox harness audit --json` for drift, then retry. `drift_report` keeps files unchanged and labels its snapshot `stale: true`. Registry and detail reads use live data with `stale: false` and need no report refresh. |
| `<relative path>: invalid SKILL.md frontmatter: <reason>` | YAML cannot be parsed, for example `description: Use it: for x`, or frontmatter delimiters are missing | Quote the value as `description: "Use it: for x"` at the reported line and column, or add opening and closing `---` lines around the YAML mapping, then rerun. Adopt and ingest previews report each bad unit and block import. `validate`, `status --json` and `update` report the same diagnostic. `metadata-sync --all --yes` skips bad units, updates good ones and exits non-zero; fix the skipped files and rerun. A UTF-8 BOM before `---` is accepted. |
| `conflicts with --skill` | `owner/repo/skill` and `--skill` select different Skills | Use matching names or remove the redundant flag. For a deeper repository path, use `https://github.com/owner/repo/tree/main/path/to/skill`. |

## Diff target selection

`pitbox diff your-skill --target pi` compares Pi's own installation, matching
`sync --target pi`. A missing own copy does not fall back to the shared folder.
Use `pitbox diff your-skill --target agents` for a shared installation (`codex`
selects that same folder), or `pitbox diff your-skill --path /path/to/installed/your-skill`
for another reviewed copy. OpenCode and Grok Build also select their
own folders when named explicitly. See [Compare Skill copies](../reference/diff.md),
[Supported agents](../reference/harnesses.md) and [Sync Skills](./sync-skills.md).

## Security scan

| Symptom | Cause | Next step |
|---|---|---|
| `scan-high` | Current bytes have an unaccepted High finding. Activation and installation are blocked. Strict intake and update can also stop before writing. | Review the named file and line, resolve the finding, then preview again. A blocked strict preview prints escaped excerpts before `BLOCK`, without `WARN` or totals. At intake or with `pitbox activate your-skill --accept-findings`, accept only after explicitly reviewing the flagged bytes. For a whole Source, `add <owner>/<repo> --install <agent>` skips the flagged Skills and exits 1; see [Install a Skill library](install-a-skill-library.md#when-a-skill-has-high-findings). Agents ask you once before adding `--accept-findings`. |
| `Nothing to apply: N blocked by High findings` | Every Skill of the Source has a High finding, so the preview offers no plan reference. | Read the findings, decide, then preview again with `--accept-findings`, or leave the Skills in the Inbox. |
| `pitbox remove` is refused (`unmanaged-copy`, `unsafe-path`, `bundle-member`) | A copy differs from the workspace, a link or junction is in the folder, or the Skill is part of a Bundle. | See [Remove a Skill](remove-a-skill.md#what-pitbox-refuses). |
| `scan-missing` / `scan-stale` before sync | `scan-missing`: the Skill was never scanned. `scan-stale`: a canonical Skill was edited or its metadata changed after the last scan. | Review changes, run `pitbox scan your-skill --json`, then preview sync again. `pitbox scan --all` records all current Skills. Strict scans with high findings record no hashes. |
| A scan receipt exists but sync still blocks | A receipt is a local convenience marker in a private file, not tamper evidence; sync rescans current content for high findings regardless of the receipt. | Fix the finding and rescan. See [Security scan](../guide/security-scan.md) for rules and false-positive reports. |
| `unscanned` | A link, unsupported entry, file over 1 MiB or the 1000-file limit prevented inspection. | Review those files separately and reduce the bundle where possible. A successful scan or hash receipt does not mean all content was inspected. |
| `scan-limit` / per-Skill limit exceeded | A per-Skill file count over 1001 regular files, directory depth 8 exceeded, or `SKILL.md` over 1 MiB. At exactly 1001 files, scanning reports its medium `unscanned` finding for the 1000-file inspection limit. | The command names the Skill, relative path and exceeded limit; split this Skill, then rerun `pitbox scan <skill>`. Oversized metadata says `<path>: SKILL.md over 1 MiB; metadata cannot be normalized; split this Skill, then rerun pitbox scan <skill>`. `scan --all` continues and records other Skills; the over-limit Skill has no receipt. |
| `SKILL.md: content transform exceeds 1 MiB` | Normalized fingerprinting cannot apply its metadata transform within the bounded memory cap. | Reduce `SKILL.md`; move supporting text to smaller reference files, then retry. No drift hash was produced. |
| `scan-state.json is invalid` | A private local receipt file is damaged. | Restore it from your private backup or remove that file and run `pitbox scan --all`. This does not replace or delete any Skills. |

## Local UI action recovery

| Symptom | Next step |
|---|---|
| `Scope or revision changed` / 409 | Refresh the affected view, inspect a new preview, and confirm only its new CLI plan. A previous `plan_ref` cannot be reused. |
| Action returned a receipt but refresh failed | Read the per-skill actions/errors, refresh the affected view, and check the observed install/request/Pack state before further action. |
| Activation returned `invalid-arguments` | Use either Skill names or `--library <id>`. Switches such as `--yes` and `--json` take no value. Run `pitbox help activate` for examples. |
| Inbox library scope changed before activation | Run `pitbox activate --library <id> --json` again, inspect the current members, and confirm only the fresh plan. To retry individual Skills after a mixed receipt, use their names. |
| Inbox activation ran out of disk space | Free disk space, then preview the Skills still in Inbox before confirming activation again. If Pitbox could not save the final receipt, keep the apply result for the latest outcomes. |
| Inbox activation returned mixed results | Check each receipt item and address its hint. Run `pitbox activate <name...> --json` with only the Skills that need attention, or reopen Inbox and select the remaining Skills. Confirm the fresh plan. See [batch activation](../guide/skill-lifecycle.md#activate-a-source-or-selection). |
| Activation stopped before a Skill was attempted (`not-run`) | Check the batch receipt with `pitbox activate --status RUN_ID --json` when you have its run ID. Reopen Inbox, review the remaining Skills and confirm a fresh plan. |
| Selected sync or deactivation ended with partial results | Inspect the receipt/run status in the [local workflows reference](../reference/local-workflows.md); resolve conflicts before any resume. There is no automatic rollback. |
| Request decision unavailable | Inspect the complete, bounded draft first; an oversized or already-decided request needs local CLI review rather than another browser confirmation. Proposal approval applies reviewed, scanned files: new Skills go to Inbox, existing Skills keep their lifecycle and installed copies stay unchanged. High findings block unless reviewed with `--allow-findings <reason>`. Lifecycle and sync approval records a decision only; review and run the action separately. See [Review agent requests](./review-agent-requests.md). |
| Navigation opens but results still say Loading | A missing projection or manual Refresh is running a registry/audit scan. Wait for the view status; subsequent navigation reuses the snapshot. Use Refresh after changes made outside Pitbox. |

## Linux and macOS

CI runs the test suite on all three operating systems, but Pitbox v0.1 was hand-tested on Windows only. If Linux or macOS behaves differently, report it through the [bug form](https://github.com/elmokirk/pitbox/issues/new?template=bug_report.yml)
with your OS, Node and Pitbox versions, reproduction steps and sanitized
`pitbox doctor --json` output. Remove personal paths and secrets before posting.

## Related pages

- [Supported agents](../reference/harnesses.md) for canonical paths, legacy move hints, Node requirements and ignored installer overrides.
- [Installation](../getting-started/installation.md) for setup.
- [Quickstart](../getting-started/quickstart.md) for first use.
- [Commands](../reference/commands.md) for CLI flags.
- [Sync skills](./sync-skills.md) for mode and batch behavior.
A workspace write or registry build fails immediately when another action holds the workspace lock, before changing source files. The error starts with `Another Pitbox action is running` and gives its age and command when known. Wait for that action to finish and retry the original command. If no Pitbox command is running, retry after five minutes: the next action clears the abandoned lock. A live process keeps its lock even after five minutes. Do not delete an active lock.

New Skills brought in with `ingest-from`, `add` or any `adopt` form require a non-empty text `description` in SKILL.md, including bundle members. Add a short sentence describing when to use the Skill and request a fresh preview. Existing Skills without a description produce a warning from `pitbox validate`; that warning alone does not invalidate the workspace.

## Selected Skill has several source copies

When `add` or `ingest-from --skill your-skill` finds identical copies, it imports one copy into Inbox and preserves `--rename`. If any copied file differs, the command lists the source folders and offers no apply. Choose the reviewed folder as the source, for example `pitbox add ./source/one --skill your-skill --rename local-skill`, or use its GitHub folder URL. The file limit still applies to the selected Skill.

## Import name already exists in the workspace

If every selected unit conflicts, `add` and `ingest-from` return `all-collided` and name the existing workspace Skills. Nothing is imported. A Skill in your workspace may still need installation in your agents.

Open the existing entry to review it, or choose a different Skill or source unit.
To keep another copy under a new canonical name, preview the existing single-unit
rename flow:

```bash
pitbox add owner/repository --skill your-skill --rename local-skill --json
```

Review the returned plan before confirming it with `--yes --expect PLAN_REF`.
The upstream name and repository remain provenance. `--rename` changes only the
selected root; it cannot resolve conflicts in bundle members. A conflicting member
skips its entire bundle. With other valid units, the default preview offers only
those units; `--strict` refuses a partial import with `strict-collision`.
Nothing overwrites an existing Skill.

`invalid-name` is a separate refusal, never an "already exists" diagnosis.
Names must use lowercase letters and digits separated by single hyphens.
Fix source names, or use `--rename` for a single root. A bad member blocks its
unit before writing to Inbox; raw invalid names are not echoed in the diagnostic.

See [Quickstart](../getting-started/quickstart.md), [CLI commands](../reference/commands.md)
and [Security scan](../guide/security-scan.md) for selection, confirmation and
scan requirements.

### Import comparison changes or lower findings appear missing

Reload the import catalog when comparison says a source changed. Source fingerprints are checked again even when a comparison is cached. The server retains catalog summaries for three seconds and at most 64 pair comparisons. Leaving the comparison cancels pending CLI work.

Use **Show Medium and Low** to reveal lower findings in the app. API scan responses include all severities; the display filter does not alter strict checks, content receipts or plan references. In the terminal, use `pitbox scan --all --severity low --sort severity --json`.

See [Adoption selection](../reference/adoption-selection.md), [Security scan](../guide/security-scan.md), and [Local UI](use-the-local-ui.md).

## Inbox activation request exceeds the size limit

For the entire Inbox, run `pitbox activate --clean-inbox --json` and confirm with its plan reference. If a specific selection exceeds the 2 MiB limit in the local UI, review a smaller selection. See [Skill lifecycle](../guide/skill-lifecycle.md#activate-a-source-or-selection).

## Maintainers: concurrent reads and writes

An explicit `pitbox sync your-skill --target pi --yes --expect PLAN_REF` holds the existing installation and workspace locks from its first canonical read through plan validation and copying. A competing action can still cause an immediate busy refusal before that read. Wait for it to finish, preview again, then apply the fresh plan reference. Interactive selection and confirmation do not hold these locks while waiting for your answer; sync revalidates the plan before copying.

Read-only workspace access acquires the same lock as writers. A full or scoped
installation audit holds it through metadata, bundle hashes, installed-file checks
and report publication. Registry reports hold it through observation and publication
too, including the terminal view. A scoped audit never replaces the global report.
During these checks, a competing Pitbox write receives Busy without changing files
or recording a successful action. After the check finishes, preview the write again
and explicitly confirm its new plan. Registry and audit remain separate observations;
their reports are not one atomic transaction. Programs that edit files without the
Pitbox lock are outside this guarantee. After the read,
any empty lock directories created by that read are removed; existing directories,
concurrent locks and newly written files are preserved.

Workspace reads and writes use the same action-lock diagnostics: a held lock reports
its age and command when known, with a hint for following progress. Access failures
and interrupted recovery retain their distinct repair instructions.

For `pitbox search "your query" --json`, failures keep `command: "search"`
regardless of the query text. MCP `registry_search` preserves the same
`workspace-busy` message and a hint to follow progress through `registry_status`.
See [operation status and busy diagnostics](../reference/operations.md). Invalid JSON, schema versions and command
identities are still refused by MCP rather than treated as search results.

## Maintainers: UI report refresh

The local UI orders its full registry and audit rebuilds and shares one running
audit with Manage in agents. A missing or invalid display snapshot can therefore
make a GET request run a CLI command that writes a derived report. These display
reads do not authorize installation changes; previews and confirmations still
check the current workspace separately.

Manage shows each Skill's result and keeps `Checking installations…` visible
during refresh. A mixed result identifies which Skills need attention and gives
a next step for each problem. If the check is unavailable, choose **Refresh
installed copies** to check again without applying the changes again.

Audits started before a known UI change are rejected even if they finish later.
Changes made in a terminal still need an explicit Refresh; snapshot age alone
does not detect every external change. For example, after a reviewed terminal
edit, refresh Skills or Installations to see the current version and copy drift.
After each UI server start, the first request for each needed report builds it
afresh, even when the saved report has a recent timestamp. Registry and full audit
builds run in order and concurrent callers share the same work. Later ordinary
navigation reuses the checked snapshots; it does not watch external edits live.
For example, after `pitbox adopt --path <installed-skill-folder>` and its reviewed
confirmation, choose Refresh in a running UI or restart the server and open Skills.
No separate terminal report command is required. External CLI or MCP operations
can still return a controlled Busy refusal. The UI never removes their locks to
complete a refresh.

For source builds with unstyled Nuxt UI controls, restart the Nuxt server and check the `@nuxt/ui` module, `UApp` root and CSS imports. See [Contributing](../../../CONTRIBUTING.md) for checkout setup.

## Maintainers: import conflict fields

The first JSON error's `message` names the existing workspace Skills and includes the next step, so a client that displays only that message still explains the refusal. Workspace presence does not establish installation in any agent.

JSON previews, results and conflict refusals include `data.conflicts`:

```json
{
  "unit_count": 1,
  "name_count": 2,
  "items": [
    {"unit_name": "your-library", "name": "first-member", "role": "member", "existing_name": "first-member"},
    {"unit_name": "your-library", "name": "second-member", "role": "member", "existing_name": "second-member"}
  ],
  "omitted": 0
}
```

`unit_count` counts skipped source units; `name_count` counts conflicting root or
member occurrences, including repeated names across different units. `role` is
`root` or `member`. `unit_name` is the planned root name; `existing_name` is the
exact canonical workspace name for a future client link. `name` is the affected
root/member name. These fields contain identifiers, never file paths or Skill
content. Clients must still render identifiers as text and escape links correctly.

At most 20 conflict items and 20 collision warnings are returned. Only names that
match the Skill-name syntax and are at most 128 characters are exposed; an unsafe
or oversized root identifier becomes `unit_name: null`. Conflict items with an
unsafe or oversized existing name are omitted rather than shortened into a
different identifier. `omitted` counts all entries excluded by those limits;
counts still cover the complete selection. The error message shows up to three
existing names and a remainder count. The existing successful-result field
`data.collisions` continues to count conflicting name occurrences.

## Installed copies look identical in Compare

Refresh with `pitbox adopt --all --catalog --json`. CRLF/LF differences now report `line-endings-only` and need no choice. A stale source ID or plan reference requires a fresh catalog and preview, including after line-ending edits. See [Adoption selection](../reference/adoption-selection.md).

### Cancelling local import checks

Cancelling a comparison terminates its hash and diff worker, including comparisons without a base copy. Queued comparisons are removed immediately. A shared catalog discovery continues while another caller still needs it; the last departing caller cancels its CLI process. CLI deadlines include queue time. Heavy adoption operations have two slots; other CLI operations have four. Each lane permits 32 waiting requests; overflow returns HTTP 503, "Pitbox is busy, try again". Cancellation settles the response immediately; the process slot remains occupied until close, or until the three-second forced-kill deadline. Cancellation does not undo completed writes.

Invalid or unavailable comparison selections and folder/name mismatches return 422: inspect the server explanation and choose a valid copy. Only a verified fingerprint mismatch returns 409 with the reload-catalog hint.

## Interrupted operation

Run `pitbox status --json` and check `last_operation`. If its status is `interrupted`, review `done_items` and any linked receipt. Completed items are kept. Use the recovery command shown by `pitbox status` to check results or preview the remaining work. See the [operations reference](../reference/operations.md).

## Stale or orphaned write lock

Run `pitbox status`. If a batch is running, wait for the displayed progress. For an untracked lock whose local owner has exited, retry after five minutes so Pitbox can clear the stale lock. When the local UI starts again, Pitbox clears a lock it can match to a dead local operation. A lock from another host never expires automatically. If that lock still blocks work, first verify no Pitbox writer is running on the host that owns it. Then move the stale `ui-actions.lock` file from the workspace's `private/local` directory and preview the action again.

## Unreadable operation history

Pitbox shows an `operation-state-invalid` warning and treats an unreadable or unsupported operation record as empty history. A new batch rebuilds the index. To preserve the old files for inspection, move the `operations` directory from `private/local` while no writer is running. Then retry status or preview a new batch.

## Agent end-to-end session fails

Check the host's stderr and version under the ignored `evidence/` directory. Verify the test-account credentials and use a native executable if the launcher reports a missing command. See [run the agent end-to-end check](run-agent-e2e.md) for executable overrides and evidence files.
