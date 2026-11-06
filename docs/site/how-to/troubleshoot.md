---
title: Troubleshooting
description: "Known issues and fixes"
navigation:
  group: How-To
  order: 2
---

# Troubleshooting

> Known issues and fixes for a local checkout.

When a checkout test reports a missing OpenCode target, its temporary config folder
must match the CLI subprocess's `XDG_CONFIG_HOME` (or its temporary home's `.config`
when empty). Shared stress fixtures and harness coverage prepare these isolated
folders independently of the caller's XDG and Claude configuration overrides.
Keep test homes and target folders temporary; do not create real harness folders
to make a test pass.

Generated-command E2E failures include the shell, source-folder index, process
status, signal, spawn error, elapsed time and whether the argument recorder ran.
An empty output with a spawn timeout is not evidence of a stale-plan refusal:
the check requires a completed exit code of 1 and `Plan changed`. Inspect that
diagnostic before investigating shell startup or CLI execution; retain the
failure rather than extending its deadline or counting it as a successful refusal.

An explicit `pitbox sync your-skill --target pi --yes --expect PLAN_REF` holds the existing installation and workspace locks from its first canonical read through plan validation and copying. A competing action can still cause an immediate busy refusal before that read. Wait for it to finish, preview again, then apply the fresh plan reference. Interactive selection and confirmation do not hold these locks while waiting for your answer; sync revalidates the plan before copying.

Read-only workspace access briefly acquires the same lock as writers. After the read,
any empty lock directories created by that read are removed; existing directories,
concurrent locks and newly written files are preserved.

Workspace reads and writes use the same action-lock diagnostics: a held lock reports
its age and command when known, followed by wait-and-retry guidance. Access failures
and interrupted recovery retain their distinct repair instructions.

For `pitbox search "your query" --json`, failures keep `command: "search"`
regardless of the query text. MCP `registry_search` preserves the same
`workspace-busy` error and wait-and-retry guidance while another action holds the
lock. Wait for that action to finish, then repeat the search; the refused search
does not change workspace content. Invalid JSON, schema versions and command
identities are still refused by MCP rather than treated as search results.

## Install / Setup

| Error | Cause | Fix |
|---|---|---|
| `No Pitbox workspace found in this directory, its parents or ~/pitbox` (JSON error code `no-workspace`; the MCP server returns it as the tool-call error) | The command needs a workspace root, but no valid `PITBOX_ROOT`, marked parent folder or marked `~/pitbox` was found. The marker is `product: pitbox` in `registry/skills.yaml`. The CLI never uses its own package folder as a workspace, and it writes nothing when it stops here. | `cd` into your workspace, or set `PITBOX_ROOT` to it, or create one with `pitbox init [path]`. `help` and `version` work anywhere. For an MCP client, set `PITBOX_ROOT` in the server entry: `pitbox connect <client>` registers the package's MCP server with your workspace in `PITBOX_ROOT`. If an older `pitbox` entry exists, connect reports a conflict and changes nothing; remove the old entry, then run connect again. A workspace without its own `registry/harnesses.yaml` or `libraries.yaml` uses the package defaults; a copy in the workspace takes precedence. |
| `PITBOX_ROOT=<path> is not a Pitbox workspace` | An explicit override has no `product: pitbox` marker | Correct or unset `PITBOX_ROOT`, or run `pitbox init <path>` in a new or empty folder. The CLI, MCP and UI never fall back from an invalid override. |
| `<path> is not empty` at `init` | The folder has files and is not a Pitbox workspace; `init` never mixes a workspace into existing files | Choose a new or empty folder. An existing workspace is reported as `already a workspace` and left unchanged. |
| `init` warns `git-unavailable` | Git is not installed or not on `PATH`; the workspace was created without `.git` | Install Git, then run `git init` inside the workspace. |
| `pitbox` is not recognized in PowerShell | `package.json` declares the binary, but no global shim was installed or npm's prefix is absent from `PATH` | Run `npm i -g pitbox`, inspect `Get-Command pitbox -All` and `npm prefix -g`; open a new terminal if `PATH` changed. |
| `pitbox` shows another version | A pnpm/npm shim earlier on `PATH` points to another checkout | Inspect `Get-Command pitbox -All` and the first shim's target; reinstall with `npm i -g pitbox` and open a new terminal. |
| PowerShell blocks `pitbox.ps1` | Script execution policy rejects the npm shim | Use `pitbox.cmd` from the same npm prefix or adjust your PowerShell policy explicitly. |
| `Apply command unavailable on Windows` and no `Next:` command | An argument needs quoting that is not portable across PowerShell, cmd.exe and Git Bash; the text preview applies nothing | Use the original arguments in a caller-controlled argument array with `shell: false` to request `--json`. Review `data.plan_ref`, then pass `--yes --expect` and that reference as separate arguments. See [command rendering limitations and Node example](../reference/commands.md). Ordinary spaces, apostrophes and Unicode remain supported in generated commands. |
| `Unknown option --...` | Misspelled or unsupported flag; the CLI rejects it before any mutation | Run `pitbox <command> --help` to see supported flags. |
| `--... is not supported by <command>` | A valid flag was used on the wrong command | Check the command-specific help rather than assuming a flag is shared across families. |
| An old installation is a link | v0.1 uses copies | Inspect `pitbox harness audit` and review the current sync plan. |
| `Node/npm CLI not found` on Windows | Node installation does not expose npm's JavaScript entrypoint next to Node | Set `PITBOX_DEBUG=1` and `PITBOX_NPM_CLI_DIR` to npm's `bin` directory; the CLI runs JS directly without a Windows shell |
| Local UI will not start or shows `CLI unavailable` | UI dependencies are missing, Node.js is too old, or the checkout's CLI cannot run | From the checkout run `npm ci`; from `ui` run `npm ci` and `npm run dev`. Check Node 22.20+ and run `node scripts/skillctl.mjs doctor` from the checkout. |
| UI returns `Local access only` / `Same-origin request required` | Request is not from the same loopback origin | Open `http://127.0.0.1:3690/` locally (or the configured port); do not use a network hostname or a remote browser. |
| UI registry/audit says projection unavailable or stale | The CLI failed to produce a fresh report, or the projection changed during refresh | Use the view's Refresh control after checking the CLI with `pitbox registry report --json` or `pitbox harness audit --json` from the checkout. Do not treat an older snapshot as success. |
| UI rejects an upload or shows `Staged file already exists` | Only one ZIP/`.skill` file up to 10 MiB is allowed; upload cannot replace an existing raw item | Choose a valid smaller file, or review the existing raw item before selecting a different filename. Folder drop and arbitrary local paths are not supported. |
| UI shows `CLI timed out`, `CLI output limit exceeded`, or `Request size limit exceeded` | The local server bounds CLI time/output and request size | Check the current state/receipt before retrying; split a large selection or inspect an oversized draft locally using the CLI. |
| `Another Pitbox action is running` | Another workspace write or registry build holds the workspace lock | Nothing was written. Wait for it to finish and retry. If no Pitbox command is running, retry after five minutes; a live process keeps its lock. |
| `Cannot find package 'yaml'` | Dependencies not installed | Reinstall the package with `npm i -g pitbox` |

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
| `lock recovery busy` | Another process is recovering a dead writer, or recovery itself was interrupted | Retry shortly. If it persists, verify that no Pitbox process is running and that the named `.lock.recovery` file is older than one minute before removing only that recovery file. Never remove an active writer lock. |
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
| `ingest-from` rejects changed Git commit or local archive | The source differs from the reviewed preview | Inspect the fresh source and its new preview; approval never authorizes arbitrary re-fetched content. If a multi-unit stage partially failed, inspect staged units and ledger before retrying. |
| `Activation plan changed` / `Active destination already exists` | Candidate changed or an active directory occupies the destination | Read the fresh preview and resolve the destination collision before confirming. |

## Sync / Deactivate

| Error | Cause | Fix |
|---|---|---|
| Existing `_disabled-` directory or broken link blocks deactivation | An old install needs inspection; the CLI will not delete it blindly | Check `harness audit --json`, inspect that path and resolve it deliberately before retrying. |
| `outside its declared targets` at deactivation | A same-name copy belongs to a harness the Skill does not target | Inspect ownership and adopt or remove that independent installation separately; the CLI preserves it. |
| Target-specific removal says `shares` | Five harnesses use one universal directory | Preview `pitbox deactivate <name> --harness agents` for the group, or `pitbox deactivate <name>` for all targets. |
| `sync failed (1)` | The installer failed; captured stderr is shown once with terminal control sequences removed | Fix the reported cause and inspect the destination before reviewing a fresh sync. JSON keeps the cause in `errors[]`. If a divergent partial copy remains, use the reviewed replacement flow below. |
| `add --install` fails after activation and the destination is missing | Staging and activation succeeded, but the installer failed before creating the target | Keep the active source; do not repeat `add`. Run `pitbox status`, then review `pitbox sync your-skill --target agents --require-plan --json` and apply with its fresh `--expect PLAN_REF --yes`. See [recovery](./sync-skills.md#recover-after-a-failed-add-installation). |
| Failed new installation leaves a partial folder; ordinary sync shows `skip` / `install-conflict` | The installer copied only part of the bundle, such as `SKILL.md` without a required reference. With no previous installation, there was no backup to restore. A successful preview exit does not mean sync installed it; applying the ordinary plan refuses the conflict. | Inspect the partial files and preserve needed local changes. Preview `pitbox sync your-skill --target agents --replace-divergent --require-plan --json`, review `plan[].diff` and `backup_dir`, then repeat those options with `--yes --expect` and this replacement preview's own `data.plan_ref`. Never reuse the add or ordinary sync plan. Apply backs up the partial copy; check `data.backups` and the complete repaired bundle. See [the replacement steps](./sync-skills.md#recover-after-a-failed-add-installation). |
| `Target required` | Non-interactive `sync` needs an explicit target | Add `--target opencode`, or run `pitbox sync` in a TTY to choose |
| `only active Skills can be installed` | The named Skill is staged, in progress or deprecated | The message names its lifecycle and the `pitbox activate <name>` command; review that plan, then sync again. |
| `only portable Skills can be installed` | The Skill declares a `runtime_scope` other than `portable`, so it is not meant to leave this workspace | Check whether it depends on workspace paths. If not, set `runtime_scope: portable` in its `skill.yaml` and sync again. |
| `is a ... not a Skill` | The record is a library bundle or another artifact type | Install its members instead; see [Libraries](../reference/commands.md). |
| `No known install directory` | The target has no verifiable harness path | Configure target verification before syncing; no installer starts. |
| Obsolete link setting | v0.1 always uses `--copy` | Remove `preferences.sync.link_kind`; doctor reports it as ignored. |
| `legacy-only` in harness audit | A harness-specific folder has a Skill, but its current universal installation is absent | Review that copy for newer changes, then move or delete the named legacy Skill folder yourself and repeat the displayed sync command. |
| `content-diverged` or `copy differs` | An installed reference, script, or SKILL.md differs from the registry bundle | Compare the whole installed directory with the source; update or reconcile it explicitly before re-syncing. |
| `did not match their complete installable bundles` | The installer exited successfully but omitted or changed bundled files | Inspect the installed directory and batch receipt, resolve the incomplete copy, then resume the run. |
| `did not match its complete installable bundle` right after a successful install while a legacy folder exists | The legacy folder only aliases the managed destination (junction or symlink, such as `~/.opencode` to `~/.agents`), so its files were counted as a second copy | Legacy locations whose real path equals, or lies inside, a managed destination are ignored as aliases of the same storage. Update Pitbox and preview again; a real separate legacy copy still needs the manual review below. |
| `library-conflicts` during install | One or more members already have different, invalid or legacy-only copies | Read `warnings[]` and inspect each existing copy; safe missing members may already have installed. |
| `Unknown batch ID` | The local checkout has no matching receipt | Run `pitbox sync-all --json` for a new plan or use a run ID from this checkout. |
| `--max-batches requires a positive whole number` | The requested execution bound is missing or invalid | Pass an integer such as `--max-batches 1`; inspect the run ID before resuming. |
| `Batch plan changed` | Skill source, version, targets, or requested link mode differ from the saved run | Review a fresh preview and start a new `sync-all` run. |
| `Another sync-all run is active` | Another run in this workspace holds the install lock | Let it finish, then retry your run; a crashed writer's lock can be recovered after five minutes. An old lock held by a live process is not stolen. |
| `Selected sync plan changed` / `Deactivation plan changed` | Scope, source, target or install state changed since preview | Re-run preview, review its changed steps, then supply the new `--expect` value. Inspect the old receipt before a new run. |
| `Plan changed or --expect missing` with `--require-plan` | The request, source, installed copy, registry, target, answers or input changed; or approval omitted the preview ref | Get a fresh `--json --require-plan` preview. Do not retry a stale ref or substitute a browser-generated hash. |
| `unverifiable or divergent same-name installs` in UI deactivation | A manual or modified installation cannot be attributed to the current governed bundle | Review its contents and ownership before deactivating. It is not removed by the protected UI path. |
| `Selection overlaps a bundle root` | A root and its nested member are selected together | Select the bundle root once, or select members without the root. |
| `shared-destination` | A requested removal shares real storage | Preview `pitbox deactivate <name> --harness agents`, or global `pitbox deactivate <name>`. |
| `Unknown or reserved setting` | The key has no current runtime effect or is misspelled | Check the [settings reference](../reference/settings.md); reserved fields stay unchanged. |

## Own-folder targets and changed copies

If an own-folder target is unavailable, complete that agent's normal config setup first. Pitbox offers `pi`, `opencode`, `cursor`, and `github-copilot` when their config folder exists and creates the Skills subfolder on install. General agents remains `agents`; Codex has no separate global folder.

A divergent selected copy blocks ordinary sync and removal. Compare the copies before choosing a version. To keep workspace content, preview `pitbox sync your-skill --target pi --replace-divergent`, review its file lists and workspace-local backup path, then repeat with `--yes --expect PLAN_REF`. Links, oversized trees, and backup paths escaping the workspace are refused. Read [choose install folders](./install-targets.md) for bounds and [JSON contract](../reference/json-contract.md) for approval fields.

## Ingest / Adopt

| Error | Cause | Fix |
|---|---|---|
| `Collision: skill name "x" already exists` | Name already governed | Partial staging handles it (other units staged); rename with a family prefix |
| `refusing to ingest: staging destination is inside the source` | Self-copy DoS guard | Ingest the parent directory or a copy |
| `refusing: path is inside the workspace` (adopt --path) | Junction into workspace | Use an external path |
| `invalid subPath (traversal)` | `..` segments in URL | Remove traversal segments |
| `unsupported npx flag` | Ingest only accepts known `skills add` flags | Pass a GitHub source or skills.sh detail URL, with `--skill <name>` when needed |
| `No valid SKILL.md or .skill archives found` | Folder has no valid skill contents | Check the archive and its SKILL.md; `adopt --path` includes `.skill` archives |
| `Multiple independent installations named ...` | Several harnesses contain different source directories for the same name | Inspect each and choose the intended source with `adopt --path <specific-folder> --json`; none is selected silently. |

## Adoption preview test failures

The adoption text-preview check in `tests/harness-coverage.test.mjs` requires no
spawn error, no termination signal, exit status exactly 0 and the existing `Next:`
command with its plan reference. Its assertion message includes `status`,
`error.code` and `error.message` when available, `signal`, complete `stderr` and
`stdout`, and `elapsedMs`. Inspect these together before investigating an empty
preview; keep the diagnostic with the failed run.

Run the focused check and its diagnostic regressions from a development checkout:

```bash
node node_modules/vitest/vitest.mjs run tests/harness-coverage.test.mjs -t "diagnoses adoption text preview preparation failure|rejects an unsuccessful adoption process|prints compact group counts and clear"
```

The regressions inject `ENOSPC` and `EACCES` into temporary candidate preparation
in real CLI children, using only disposable homes and temporary folders. Both
must exit 1 with empty stdout and the injected error on stderr, leaving source
and workspace bytes unchanged and no adoption preparation directories behind.
The controls require a successful preview; the existing plan, stale-reference
and apply checks remain in place. These injected errors exercise error handling
without filling a disk or changing real permissions. They do not establish the
cause of an earlier empty preview. If that run lacks process diagnostics, its
cause remains unresolved; a later passing run does not prove a historical fix.
The child-process deadline remains 20 seconds.

## Registry / Conflicts

| Error | Cause | Fix |
|---|---|---|
| `invalid library <x>` | Library must be `null` or a real bundle ref | Set `library: null` (category is NOT library) |
| `duplicate <name>` at validate | Half-staged dir (old bug) | Delete the dir + `pitbox registry build --yes` |
| `Choose exactly one provenance scope` | A name and `--all`/`--library`/`--group` were combined | Select one scope and inspect `provenance set ... --json` before applying. |
| `behavior changed without version bump` | SKILL.md changed without version bump | `pitbox update <skill> --bump patch` or manually bump `version:` in `skill.yaml` + SKILL.md |
| `registry check` fails after updating Pitbox | The registry hashes became line-ending neutral (fingerprint version 4). `validate` skips older fingerprints, so it does not report this | Run `pitbox registry build --yes` once to migrate the registry |
| `live backup preserved at` during update | Installing and then restoring a prepared replacement both failed | Stop further updates. Preserve that backup and inspect the live path before manually recovering the old tree; do not delete the backup. |
| Update snapshots use more local disk | Automatic snapshot pruning is disabled to protect recovery points | Review `private/updates/` yourself before removing old copies; no command deletes them on your behalf. |
| `Cannot safely copy a linked file` | An update or recovery source contains a symlink that would otherwise be dropped | Resolve the link explicitly before retrying; the live Skill is left intact. |
| Update decision required | A non-interactive update reached a conflict without approval | Preview with `update <name> --json`; run in a terminal to choose or pass `--yes` to accept the printed recommendation. |
| `Harness-copy replacement requires --expect` | A `workspace-newer` or `direction-unknown` warning requires approval of the reviewed replacement | Review both paths and the short SKILL.md diff, then run the printed `--yes --expect` command. Missing or equal installed versions cannot prove freshness. |
| `Snapshot restore requires --expect` / `Plan changed or --expect missing` | Restore approval is absent or differs from the selected snapshot or current Skill tree | Preview `update <name> --restore-snapshot --json` again and use its `data.plan_ref` with `--yes --expect`. Keep any reviewed `--force` or scan flags; `--force` never bypasses a reference mismatch. |
| `schema mirror mismatch` | `schema_version` in SKILL.md ≠ skill.yaml | Align both to `1` |
| Trigger-audit finds many conflicts | Description bloat | Read `suggestions[]` in `--json` output (suggestedTrimTokens) |
| Duplicate audit flags a shared source | Several Skills come from the same upstream repository/ref | Treat it as a source grouping, not proof of duplicate content; compare each Skill before any lifecycle change. |
| Duplicate audit reports `unscanned` | A linked or unreadable reference cannot be compared without following it | Review the affected Skill locally; absence from exact candidates does not clear it. |
| MCP drift returns `stale: true` or `harness-audit-missing` | The harness audit snapshot can be old or absent | Run `pitbox harness audit --json` for drift, then retry. `drift_report` keeps files unchanged and labels its snapshot `stale: true`. Registry and detail reads use live data with `stale: false` and need no report refresh. |
| `<relative path>: invalid SKILL.md frontmatter: <reason>` | YAML cannot be parsed, for example `description: Use it: for x`, or frontmatter delimiters are missing | Quote the value as `description: "Use it: for x"` at the reported line and column, or add opening and closing `---` lines around the YAML mapping, then rerun. Adopt and ingest previews report each bad unit and block staging. `validate`, `status --json` and `update` report the same diagnostic. `metadata-sync --all --yes` skips bad units, updates good ones and exits non-zero; fix the skipped files and rerun. A UTF-8 BOM before `---` is accepted. |
| `conflicts with --skill` | `owner/repo/skill` and `--skill` select different Skills | Use matching names or remove the redundant flag. For a deeper repository path, use `https://github.com/owner/repo/tree/main/path/to/skill`. |

## Diff target selection

`pitbox diff your-skill --target pi` compares Pi's own installation, matching
`sync --target pi`. A missing own copy does not fall back to the shared folder.
Use `pitbox diff your-skill --target agents` for a shared installation (`codex`
selects that same folder), or `pitbox diff your-skill --path /path/to/installed/your-skill`
for another reviewed copy. OpenCode, Cursor and GitHub Copilot also select their
own folders when named explicitly. See [Compare Skill copies](../reference/diff.md),
[Supported harnesses](../reference/harnesses.md) and [Sync Skills](./sync-skills.md).

## Security scan

| Symptom | Cause | Next step |
|---|---|---|
| `scan-high` / blocked by strict scanning | The preview contains a high finding and `--strict` or `preferences.scan.strict` is enabled. Nothing is staged or installed for that blocked Skill. | Strict text output lists only blocking Skills' high `FINDING` file:line locations and escaped excerpts before `BLOCK`, without `WARN` or totals. Review the named file and line, remove the unsafe content, then request a new preview. Use `--no-strict` only after explicitly reviewing a false positive; the warning remains visible. |
| `scan-missing` / `scan-stale` before sync | `scan-missing`: the Skill was never scanned. `scan-stale`: a canonical Skill was edited or its metadata changed after the last scan. | Review changes, run `pitbox scan your-skill --json`, then preview sync again. `pitbox scan --all` records all current Skills. Strict scans with high findings record no hashes. |
| A receipt exists but strict sync still blocks | A receipt is a local convenience marker in a private file, not tamper evidence; sync rescans current content for high findings regardless of the receipt. | Fix the finding and rescan. See [Security scan](../guide/security-scan.md) for rules and false-positive reports. |
| `unscanned` | A link, unsupported entry, file over 1 MiB or the 1000-file limit prevented inspection. | Review those files separately and reduce the bundle where possible. A successful scan or hash receipt does not mean all content was inspected. |
| `scan-limit` / per-Skill limit exceeded | A per-Skill file count over 1001 regular files, directory depth 8 exceeded, or `SKILL.md` over 1 MiB. At exactly 1001 files, scanning reports its medium `unscanned` finding for the 1000-file inspection limit. | The command names the Skill, relative path and exceeded limit; split this Skill, then rerun `pitbox scan <skill>`. Oversized metadata says `<path>: SKILL.md over 1 MiB; metadata cannot be normalized; split this Skill, then rerun pitbox scan <skill>`. `scan --all` continues and records other Skills; the over-limit Skill has no receipt. |
| `SKILL.md: content transform exceeds 1 MiB` | Normalized fingerprinting cannot apply its metadata transform within the bounded memory cap. | Reduce `SKILL.md`; move supporting text to smaller reference files, then retry. No drift hash was produced. |
| `scan-state.json is invalid` | A private local receipt file is damaged. | Restore it from your private backup or remove that file and run `pitbox scan --all`. This does not replace or delete any Skills. |

## Local UI action recovery

| Symptom | Next step |
|---|---|
| `Scope or revision changed` / 409 | Refresh the affected view, inspect a new preview, and confirm only its new CLI plan. A previous `plan_ref` cannot be reused. |
| Action returned a receipt but refresh failed | Read the per-skill actions/errors, refresh the affected view, and check the observed install/request/Pack state before further action. |
| Selected sync or deactivation ended with partial results | Inspect the receipt/run status in the [local workflows reference](../reference/local-workflows.md); resolve conflicts before any resume. There is no automatic rollback. |
| Request decision unavailable | Inspect the complete, bounded draft first; an oversized or already-decided request needs local CLI review rather than another browser confirmation. Approval never executes the requested action. |
| Navigation opens but results still say Loading | A missing projection or manual Refresh is running a registry/audit scan. Wait for the view status; subsequent navigation reuses the snapshot. Use Refresh after changes made outside Pitbox. |
| Nuxt UI controls are unstyled after dependency installation | Restart the Nuxt server; check the `@nuxt/ui` module, `UApp` root and CSS imports. See Theme customization. |

## Linux and macOS

CI runs the test suite on all three operating systems, but Pitbox v0.1 was hand-tested on Windows only. If Linux or macOS behaves differently, report it through the [bug form](https://github.com/elmokirk/pitbox/issues/new?template=bug_report.yml)
with your OS, Node and Pitbox versions, reproduction steps and sanitized
`pitbox doctor --json` output. Remove personal paths and secrets before posting.

## Related pages

- [Supported harnesses](../reference/harnesses.md) for canonical paths, legacy move hints, Node requirements and ignored installer overrides.
- [Installation](../getting-started/installation.md) for setup.
- [Quickstart](../getting-started/quickstart.md) for first use.
- [Commands](../reference/commands.md) for CLI flags.
- [Sync skills](./sync-skills.md) for mode and batch behavior.
A workspace write or registry build fails immediately when another action holds the workspace lock, before changing source files. The error starts with `Another Pitbox action is running` and gives its age and command when known. Wait for that action to finish and retry the original command. If no Pitbox command is running, retry after five minutes: the next action clears the abandoned lock. A live process keeps its lock even after five minutes. Do not delete an active lock.

New Skills brought in with `ingest-from`, `add` or any `adopt` form require a non-empty text `description` in SKILL.md, including bundle members. Add a short sentence describing when to use the Skill and request a fresh preview. Existing Skills without a description produce a warning from `pitbox validate`; that warning alone does not invalidate the workspace.

## Selected Skill has several source copies

When `add` or `ingest-from --skill your-skill` finds identical copies, it stages one candidate and preserves `--rename`. If any copied file differs, the command lists the source folders and offers no apply. Choose the reviewed folder as the source, for example `pitbox add ./source/one --skill your-skill --rename local-skill`, or use its GitHub folder URL. The file limit still applies to the selected Skill.
