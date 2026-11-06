# Changelog

All notable changes to Pitbox are documented here. Versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

### Added

- Install a Skill in one reviewed command: `add --install <targets|default>` covers staging, activation and sync in a single plan, and a terminal run without the option offers the same step after staging. Success names the workspace root and the harness folders written.

### Fixed

- Make the notices scheduling regression deterministic by completing unblocked fixture reads synchronously, retaining sibling progress, complete ownership evidence, bounded reads and output checks.

- Share the notices generator's eight bounded source-read slots across files within large packages. Complete ownership evidence and licence bytes remain unchanged; regeneration keeps its existing 60-second limit.

- Clarify prepublication installation from the reviewed local archive, adoption of existing Skills in bounded batches, deliberate install-target selection, and the Node, platform and Hermes integration limits.

- Fix UI test portability by canonicalizing test-owned temporary directories, checking shipped lifecycle badges without private design files, and keeping scan metadata private while preserving exact preview destinations on POSIX and Windows.

- Fix the package gate's recognition of quoted installer child commands, and reduce redundant recovery-test setup and final reads while retaining both failure journeys and their integrity checks.

- Read notices package manifests and sources through native `fs.readFile` with `node:util`'s `promisify`, retaining eight independent slots, complete ownership analysis, deterministic bytes and refusal before writing on read errors. The existing regeneration deadline is unchanged; performance must be verified on the release candidate.

- Run the root notices test file before the other root tests using native Vitest project groups, avoiding overlap within the suite while retaining every test, the remaining files' four-worker pool, the separate package gate and all existing deadlines.

- Accept npm 11 array and npm 12 name-keyed `npm pack --json` manifests in packaging, release artifact selection and package checks; reject empty, ambiguous, foreign or malformed manifests while retaining package-content, privacy, integrity and size checks.

- Diagnose adoption text-preview test failures with exit status, spawn error, signal, stderr, stdout and elapsed time; require exit 0 alongside the existing plan command. Isolated filesystem-fault regressions verify refusal and unchanged data without claiming a cause for historical empty output.
- Resolve Edit's own temporary preparation directory before checking its candidate, allowing macOS temporary-directory aliases while continuing to reject linked proposals, linked bundle entries and hard-linked files.
- Keep offline demo and notices regression fixtures portable across Linux and macOS: replace demo path tokens without rewriting temporary paths, verify the stubbed installer arguments, and canonicalize notices fixture paths so negative build checks execute through temporary-directory aliases.
- Isolate test installation targets from the caller's XDG and Claude configuration overrides so OpenCode coverage prepares the same temporary folders that the CLI uses.
- Require a completed exit code of 1 for generated-command stale-plan E2E checks; report shell spawn errors, signals, elapsed time and whether the argument recorder started instead of only reporting a missing refusal message.

- Explain duplicate ZIP and .skill uploads as an existing staged filename, with guidance to review that file or rename the upload, instead of incorrectly reporting a scope or revision change. Keep overwrite refusal and fresh-preview guidance for other conflicts.

- Keep third-party notices reads active for at most eight packages, starting the next package as each slot becomes free instead of waiting for the slowest package in a batch. Preserve complete source analysis, deterministic notice bytes, build-tool ownership evidence and the existing regeneration deadline. Propagate read failures before writing notices.

- Compare explicit Pi, OpenCode, Cursor and GitHub Copilot targets in their own installation folders, matching `sync --target`; keep `agents` and its `codex` alias on the shared folder. Missing copies fail without falling back or changing files.

- Document recovery when a failed new installation leaves a partial bundle: ordinary sync previews can succeed with a conflict, application refuses replacement, and a fresh reviewed `--replace-divergent` plan repairs it with a backup. Shared root, E2E and five-cycle stress coverage now checks both early and late failures, complete bundle bytes, and unchanged source and neighboring installations.

- Serialize the Skills page's registry and installation-audit refreshes so its own CLI calls do not contend for the workspace lock. Ignore repeated in-flight refresh clicks; keep failure feedback and explicit retry. Snapshot age is not realtime change detection.

- Show captured installer stderr in text-mode sync failures, stripping terminal control sequences while retaining nonzero exit and valid JSON. A failed `add --install` keeps its active source and can recover through reviewed `sync`; regression, E2E and repeated stress coverage exercise that path.
- Reject build-only `deepmerge` modules in shipped UI bundles; document the current build-time advisory instead of an obsolete audit finding.
- Clarify multi-workspace global installation limits, upstream `skills` capabilities and the clean-export publication boundary.

- A refused sync names its own reason and next step: a staged Skill reports its lifecycle and the `pitbox activate <name>` command, a non-portable Skill reports its `runtime_scope`, and a non-Skill artifact says so instead of all three sharing one message.

- `doctor` reports Node, Git and the pinned installer once instead of twice, and lists agents you have not installed on a single line.

- Reuse workspace records and validation within selected-removal previews, avoiding a full workspace reload for every selected Skill. Execution retains fresh per-Skill source and installation checks, existing locks, and partial-failure receipts.

- Reuse the locked edit preparation inventory to avoid redundant workspace scans while preserving full hashing, fresh pre-write identity and bundle checks, and unchanged registry refresh.

- Reuse the prepared proposal only within the same held approval write lock, avoiding a redundant workspace scan and candidate preparation. Recheck the selected source, manifest and links before writing; external changes leave the request pending without overwriting files. Candidate cleanup also runs on approval refusals and write errors.

- Keep explicit single-Skill `sync --yes --target` under the existing installation and workspace locks from its first read through checked copy, closing an internal release/reacquire gap while preserving stale-plan refusal and unlocked human prompts.

- Read-only workspace access removes its temporary empty lock directories while preserving existing directories, concurrent locks and new content.

- Keep the CLI search command identity in error envelopes so MCP search preserves retryable workspace-lock errors and their guidance while continuing to refuse malformed responses.

- Generated review/apply commands quote ordinary Windows paths, spaces, apostrophes and Unicode for PowerShell, cmd.exe and Git Bash. Actual shell execution checks exact arguments and stale-plan refusal. On Windows, complex arguments that cannot be quoted portably now produce an explicit command-generation refusal without applying or prompting; JSON previews and caller-controlled argument-array application remain available and tested, including stale-plan rejection and unchanged source/neighbor files. POSIX retains Bash-compatible literal quoting.

- Test and publish the same hashed release tarball, preventing an unchecked second UI build during publication.
- Permit only exact approved product author fields and the exact license copyright line during export and package leak checks; matching private terms elsewhere still block output, without leaving a partial export.

- Protect workspace inventory and live MCP reads during canonical directory replacement; report retryable busy/stale reads instead of incomplete inventories or raw missing-file errors. Local edits read under the action lock, and single-Skill sync rechecks its preview under that lock before copying.
- Keep recovery-lock refusals actionable and distinguish lock-access failures from another active writer; failed acquisition leaves workspace content unchanged.
- Invalid governed Skills show repair guidance in Compare and CLI diff instead of being treated as ungoverned copies to adopt.

- Unchanged Pack updates explain that members and description match, with no apply command, Pack rewrite or operation receipt; member order alone is ignored.

- Preserve original GitHub Skill names, folders and selected branches across local renames; batch updates compare and apply under the governed name, with an explicit source-mapping repair for legacy imports.

- Resolve identical selected source copies before library construction and rename; refuse differing copies with explicit folder-selection guidance.

- Require non-empty SKILL.md descriptions on ingest and every adoption form, using the proposal validator; warn about missing descriptions in existing workspaces without invalidating them.

- Open Compare immediately with a loading state and audit only the selected Skill; page views and diffs preserve the global audit snapshot.

- Ingest text previews have tested, runnable confirmation commands; replacement reviews end with one confirmation line and show each skip reason once.

- Use consistent text previews for Pack changes/export, registry rebuilds, every adoption form and single/batch updates: warnings and differences precede one final runnable `Next:`, successful previews exit 0, and already-absent removals offer no redundant apply. Oversized multi-Skill imports suggest `--skill <name>` or a folder URL.
- Reject proposal frontmatter with missing, blank or non-string descriptions at queue and approval; distinguish bounded YAML syntax diagnostics from name mismatches without spending quota.
- Preserve successful source writes when derived projections fail; include recovery warnings in every JSON receipt, including batches, and report only actually written projection files.

## 0.1.0

First public release: one local, Git-versioned workspace of Agent Skills, scanned before installation and synced into six coding agents.

### Added

- Include third-party licence notices for the code bundled with the local UI.

**CLI**

- Create a workspace with `init`; bring in Skills from installed copies with `adopt`, or from GitHub, skills.sh, folders and archives with `add` and `ingest-from`.
- Activate, update, sync and turn off Skills without deleting their workspace source. Install into Claude Code, Codex, Cursor, GitHub Copilot, OpenCode and Pi.
- Search the registry, edit descriptions and text files, manage tags, and inspect overlapping triggers or duplicate Skills. Updated dates and actor labels record content changes; lifecycle and installation actions appear in the operations log.
- Run `doctor` for setup checks, registry freshness, target access and recovery hints. Use the documented JSON envelope for scripts.

**Safety**

- Refuse a workspace write immediately if another action holds the workspace lock. The message gives its age, command when known, and retry guidance; abandoned locks recover after five minutes.
- Explain skipped installs and replacement files and backups in text previews; name batch Skills, omit empty request fields, and show apply guidance only before an applicable change. Stale references name the fresh preview command.

- Review write plans before confirming: every write command prints its plan and the exact command that applies it, and the generated registry stays current after each change. Risky operations require the matching `--expect PLAN_REF`; changed inputs require a fresh preview.
- Scan Skills on ingest, adopt, update and before sync, with findings by file and line. High findings block batch updates unless explicitly reviewed with `--allow-findings` on check and apply. Scans are a tripwire, not a source review or proof of safety.
- Back up copied installations before replacement or update; restore them after a failed external installation. Receipts list backups; retention keeps the latest three per Skill and target plus all backups younger than fourteen days.
- Audit per-target drift, older copies, unversioned differences, external edits, invalid folders and broken links. Compare bounded file differences before choosing which copy to keep. Linked folders are aliases, not additional copies.
- Keep local preferences, requests and logs private. Pack exports omit workspace manifests and actor labels. Local operations work offline; remote imports, source checks and installer downloads need network.

**Agents and MCP**

- Give agents local registry search, Skill detail, drift reports and Pack listings through the stdio Model Context Protocol (MCP) server. Registry and Skill detail reads reflect the current workspace and installations; drift reports read the audit snapshot.
- Review agent proposals and lifecycle or installation requests in an owner-controlled queue. Proposal approval applies reviewed files, validates against the current registry baseline and keeps the version for identical content; material changes receive a patch bump. Other approvals require a separate reviewed action. Denials can include an owner reason, and agents can check pending, approved, denied or expired decisions by request ID, with original request reasons and completion derived from current state.
- Preview MCP connections for Claude Code, Codex and OpenCode. Claude Code uses its user-scope CLI by default; project configuration is explicit.

**Plugins**

- Claude Code and Codex plugins provide registry reminders, the operator Skill and MCP access through native marketplaces.
- Pi and OpenCode extensions offer local search and detail tools. A portable Hermes plugin provides an explicitly enabled registry reminder and local MCP access. See the [plugin guide](docs/site/how-to/install-plugins.md).

**Local UI**

- Browse, search and filter Skills, read Markdown safely, inspect files and scans, and review edits and tag changes in an optional local browser UI.
- Manage Skills and Packs across agents in one matrix, review exact changes, and retain per-item receipts. Fresh audit snapshots make the dialog quick to reopen; Refresh installed copies checks current folders on demand. Every write still re-checks current state.
- Compare installed copies with clear target labels, including Codex legacy folders. Installation findings use shared coloured badges, icons and visible labels.
- Review Inbox proposals with file differences, scan findings, questions and an optional denial reason. Approved actions stay visible until completed; today's completed decisions sit in a collapsed Done list.
- Check upstream sources explicitly, inspect findings and backups, and apply a matching batch plan. Blocked Skills direct you to review findings before proceeding.

**Packs**

- Curate private member lists with revision checks and reviewed create, update and delete actions.
- Export an audited, standalone Skill repository with pinned external references, a Claude Code marketplace and drift checks. Recipients can install with `npx skills add` or the marketplace without Pitbox.

### Known limitations

- Pitbox v0.1 is not manually tested on macOS; the CI configuration includes macOS tests.
- Scanning does not measure whether a Skill improves an agent's results. Skill Lab is outside the v0.1 npm package.
- Manage in agents may show a snapshot up to five minutes old; refresh it to inspect external changes. Missing or stale snapshots require a full audit.
- The UI has no scan override or per-Skill batch selection. The update command supports `--allow-findings` only with `--all`.
