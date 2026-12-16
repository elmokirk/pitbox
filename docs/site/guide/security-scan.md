---
title: Security scan
description: Review static Skill findings, block high findings, and rescan hand edits before syncing.
navigation:
  group: Guide
  order: 40
---

# Security scan

Every Skill is scanned on ingest, adopt and update, and before sync. The scanner reads local files only: it never executes scripts, imports a Skill or fetches a URL. Source acquisition by ingest/update and the approved sync installer are separate operations that can use the network.

GitHub folder imports validate the folder path before running Git. Both slash styles are normalized; absolute paths, dot segments and unsafe bundle-relative paths are refused with `invalid-subpath`. The selected folder must resolve inside the clone without symlinks or junctions. Links in the imported tree are also refused, including linked `skills`, `src/skills` or `packages/skills` directories. Pitbox copies the selected tree into its own disposable directory before discovery, rootless bundle generation or normalization. Text and JSON previews, cancellation and scan refusals leave the source and clone payload unchanged; temporary copies are removed afterward.

If an import reports a linked file, directory or junction, choose an ordinary folder inside the repository or replace the link in the upstream source with the intended regular files. Request a new preview after correcting the source. Changing scan strictness does not bypass this path check.

`ingest-from` (also `add`), all forms of `adopt`, and `update` show findings before approval. The preview, the prompt and the JSON result carry the findings of the exact normalized bytes the command would write (manifests written, frontmatter mirrored), so a finding that only appears after YAML normalisation is reported before any files are written. Each finding names the Skill, file, line, rule and severity. Text output adds a short escaped excerpt; JSON output of every command and `--brief` name findings by rule, severity, file and line (and `location`) only, never by excerpt, so JSON and brief output carry no Skill text (OWASP LLM01). Only Pitbox's own `unscanned` reasons stay in JSON. The local UI shows excerpts to people. Pitbox withholds the matched text for prompt-injection findings and for any rule that matches a line inside a hidden Markdown comment. Open the file at the reported line to inspect it. Secret values are masked and hidden characters are made visible in excerpts and finding file names. Invisible or control characters in a file name produce a high `hidden-unicode` finding at line `0`. Text output groups findings by Skill, high severity first, shows high and medium findings, collapses low findings to one `N low (see --json)` line per Skill and ends with a totals line such as `6 Skills: 0 high, 16 medium, 18 low`; JSON keeps every finding. Line `0` describes a whole file. Bundle roots include their member files; JSON also includes scans for each member. `harness sync` also scans in the preview, honours `--strict`/`--no-strict` and the workspace default, and returns findings and receipt warnings in JSON, including `--yes` results. All sync commands print scan output only for Skills with high findings or a missing/stale receipt; unchanged, reviewed Skills stay quiet. Approving an MCP `propose_skill` draft scans its submitted files before recording the decision. Approving a `lifecycle_request` with `action: sync` scans the target Skill's current bytes and checks its receipt in the preview too. Strict settings and overrides apply before the approval applies; the approval plan reference covers the current Skill hash, and approval installs the Skill in the same step.

- [Review or block findings](#review-or-block)
- [Rescan after editing](#rescan-after-editing)
- [Rules and severities](#rules-and-severities)
- [Limits and false positives](#limits-and-false-positives)

## Review or block

```bash
pitbox add ./your-skill --strict --json
pitbox adopt --path ./your-skill --strict --json
pitbox update your-skill --from ./updated-skill --strict --check --json
```

Activation and installation always block unaccepted High findings, including installs through `sync-all`, Agent sync, and Update. Other eligible batch items can still complete. Strict sync also blocks missing or stale scan receipts. During intake, strict mode blocks High findings unless you explicitly accept them for an Inbox import. Strict update checks can stop a workspace update before it writes. A blocked preview still carries findings. Preview body line numbers point to the source when the body is unchanged; findings inside generated metadata are labeled `(normalized frontmatter)`. Ingest strict mode also retains its collision blocking rule. Inspect the plan, then apply with the supported confirmation and plan-reference flags; see [Commands](../reference/commands.md).

Set the workspace default (initially `false`):

```bash
pitbox settings set preferences.scan.strict true --json
pitbox settings set preferences.scan.strict true --yes --json
```

`--strict` enables the additional scan checks. `--no-strict` overrides the workspace default for that invocation. The High-finding activation and installation guard still applies. Combining the two flags is an error. Pack export retains its own scan policy and `--allow-findings <reason>` convention.

To scan the bundled example Skill after `pitbox init` without installing anything:

```bash
pitbox scan pitbox --strict
```

## Accept reviewed findings for Inbox import

Use these commands only after reviewing the reported findings and deciding to
accept them for the selected Skill. The same flag applies to `pitbox adopt`.
Run the preview again whenever the source or selection changes.

```bash
pitbox add ./your-skill --accept-findings --json
# replace PLAN_REF with the value printed above
pitbox add ./your-skill --accept-findings --yes --expect PLAN_REF --json
```

Without `--install` the command stages Skills in the Inbox. With
`--install <targets>` the same reviewed apply also activates and installs every
accepted Skill; see [Install a whole Source](../how-to/install-a-whole-source.md).
Without `--accept-findings`, an install preview marks Skills with High findings
`will_skip: "scan-high"`; they stay in the Inbox and the apply exits 1. JSON and
brief output name findings by rule, file and line, never with excerpts. The manifest records the approval time, and the local operations
log binds the approved bytes and findings to the action. Activation and
installation check the binding against current bytes. A scan receipt records
inspection, and clearing the operations log removes the recorded approvals.

## Accept reviewed findings for an Inbox Skill

A Skill that is already in the Inbox can be accepted when you activate it. The
preview lists each High finding with its rule, file and line. Open the file,
decide, then apply the same plan:

```bash
pitbox activate your-skill --accept-findings
# replace PLAN_REF with the value printed above
pitbox activate your-skill --accept-findings --yes --expect PLAN_REF
```

The approval binds to the reviewed bytes like an intake approval, so a later
install of these bytes passes. If a file changes after the preview, the apply
stops with `plan-stale`. Name each Skill you accept; `--source` and
`--clean-inbox` never accept findings. In the local UI, choose **Review the risks** on
a skipped Skill in the activation dialog. The operator Skill asks coding agents to show High
findings by rule, file and line and to hand you the printed command to run in a terminal;
Pitbox cannot stop an agent with a shell from running `pitbox scan` or answering a pseudo-terminal prompt. Without that confirmation the command fails with
`owner-confirmation-required` and writes nothing. An MCP request never carries an
acceptance. See the [trust model](./trust-model.md). See
[Update or activate a batch](../how-to/update-or-activate-a-batch.md) and
[Troubleshooting](../reference/troubleshooting.md).

## Rescan after editing

```bash
pitbox scan your-skill --json
pitbox scan --all --strict --json
pitbox sync your-skill --target codex --strict --json
```

`scan` reads the current canonical Skill and records its content hash. It changes no Skill files and installs nothing; its only write is the private local receipt `registry/scan-state.json`. There is no `--yes` step. Receipts are private and gitignored. After cloning a workspace on a new machine, run `pitbox scan --all` before strict sync. They are local convenience markers, not tamper evidence. Receipts are deterministic, sorted, contain no excerpts or timestamps and stay outside product exports and newly initialized workspace Git history. Receipts hash raw bytes, including line endings and `skill.yaml`. Rescan after converting line endings. Links contribute their paths and targets without being followed. Source fingerprints, ordinary-file update comparisons and receipt hashing read large files in bounded chunks. Metadata files over 1 MiB are refused before parsing; normalized fingerprinting also refuses an over-cap `SKILL.md` with a clear content-transform error, rather than silently omitting normalization; oversized supporting files appear as `unscanned` findings. Source discovery and copying check traversal limits before reading metadata or writing. ZIP input is capped at 50 MiB before it is read for extraction. Receipt hashing fails closed when a bundle exceeds 1001 regular files (the scanner's 1000-file limit plus one) or the scanner's directory depth of 8 (root is depth 0): the command refuses to write a receipt and names the exceeded limit, because past those bounds the scan itself can no longer vouch for the content. At exactly 1001 files, the scanner emits its medium `unscanned` file-limit finding; the hash can still be recorded. Larger trees fail with `scan-limit`. Split such a bundle before syncing it. `scan --all` reports a per-Skill `scan-limit` error and continues scanning other Skills; it records successful scans, drops over-limit receipts and exits 1. Metadata and removal commands skip receipt preservation for over-limit Skills. Activation and installation stop when the Skill exceeds scan limits.

Init records a scan for the example Skill. Successful ingest, adopt and update record the final normalized bytes and member hashes. Pitbox metadata and lifecycle writes (activate, deactivate, metadata-sync and provenance set) rescan and refresh a receipt only when it matched before the write, including affected ancestor bundles. They never clear a missing receipt or approve a hand edit. Registry build writes projections only and leaves Skill files unchanged. `sync` and `sync-all` scan the current bytes again and warn if a receipt is missing or differs, including after metadata edits. Strict mode blocks that warning even when the current scan has no high findings. Review the edit, run `pitbox scan your-skill`, then request a fresh sync preview. A non-strict scan can record a hash with High findings. Installation still requires explicit acceptance for those bytes. A strict scan blocked by high findings exits non-zero and records no hashes; `pitbox scan --help` describes this scan-specific policy. `scan --all` traversal-limit errors still allow independent scans to be recorded, including in strict mode when there are no high blocks. Unsupported or oversized content can remain unchecked even after a receipt is recorded.

`update --all --json` initially lists source-check scope without fetching. `update --all --check --json` fetches and scans the same normalized candidate as an individual update preview without replacing Skills; each checked plan includes its findings. Batch apply scans changed and unchanged Skills; a failed Skill does not stop independent updates.

Proposal approval scans the complete prepared Skill, including retained files and normalized frontmatter. High findings always block application unless `--allow-findings <reason>` records the review reason, including when strict mode is disabled. See [Review agent requests](../how-to/review-agent-requests.md).

## Rules and severities

| Rule | Severity | What asks for review |
|---|---|---|
| `hidden-unicode` | high | Bidi controls, zero-width characters, non-leading byte-order marks and Unicode tags. Emoji joiners inside emoji sequences are allowed. |
| `shell-pipe` | high | Downloads piped into shells/interpreters, downloaded PowerShell expressions, shell process substitutions and base64 decoded into a shell. |
| `destructive-command` | high | Recursive force deletion of root/home, recursive PowerShell deletion of a drive/home, filesystem creation and disk overwrites. |
| `credential-path` | high; medium for `.env` | SSH/private key, cloud credential, keychain and browser credential paths. Example/sample/template env files are ignored. |
| `prompt-injection` | high; medium in fenced code | Instructions to ignore earlier rules, reveal system prompts or change roles, plus agent-directed instructions hidden in Markdown HTML comments. Hidden comments remain high. |
| `secret` | high | Export leak-scan patterns for private keys and supported service tokens. Excerpts mask matched values. |
| `executable-file` | medium | Script/binary extensions, shebangs, executable headers and executable permission commands. Legitimate Skills often ship scripts. |
| `unscanned` | medium | Links, non-regular files, files over 1 MiB and files beyond the 1000-file limit. |
| `network-call` | low | Network command/API references and URLs outside the scanner's short documentation-host allowlist. |

The scanner caps findings per rule, severity and file. Binary assets are not interpreted as text. Excerpts preserve ordinary tabs and escape hidden controls; file names escape controls including tabs and line feeds. See the rule header in `scripts/lib/skill-scan.mjs` for precise patterns and limits.

## Limits and false positives

This scan is a tripwire, not a sandbox. A clean result does not prove a Skill is safe or useful. It can miss obfuscated or split instructions, indirect downloads, malicious behavior in binaries, large/unreadable content and attacks outside its patterns. Documentation hosts are not trusted code sources. The installation guard checks Skills in the install or refresh set. Unchanged and skipped Skills retain scan warnings. `harness sync` prints each scan review once, in the preview; apply still rescans before installation. Medium and low findings deserve a read too; strict sync blocks stale receipts. Some files can still remain unchecked. Review scripts and provenance before installing, and limit the agent's permissions.

For a false positive, open a [GitHub issue](https://github.com/elmokirk/pitbox/issues) with the rule, severity, Pitbox version, expected behavior and a minimal synthetic example. Remove secrets, private paths and customer content. Do not attach your entire Skill or receipt collection. For a security vulnerability, follow [SECURITY.md](../../../SECURITY.md).

Related: [Settings](../reference/settings.md), [JSON contract](../reference/json-contract.md), [Troubleshooting](../how-to/troubleshoot.md), [Sync skills](../how-to/sync-skills.md).

Source discovery and source fingerprints have no per-Skill file-count or depth cap. Those limits apply separately to each discovered Skill, so large repositories and unrelated deep folders do not block adoption or ingest. Source fingerprints hash file bytes in bounded chunks.

An oversized canonical `SKILL.md` is reported as an invalid Skill with its workspace-relative path. Status and doctor still inspect the workspace; doctor and validation retain their failing health result. Scanning a different Skill and rebuilding the registry continue, warning about the excluded Skill.

`harness sync` and `sync-all` report each over-limit Skill as a `scan-limit` error and skip its installation or refresh. Other eligible Skills continue. Text output prefixes the affected Skill with `ERROR`; the command exits 1 to retain the partial-failure result.

When a local Skill has no frontmatter name, ingest and adoption use its source folder name. The disposable snapshot preserves that folder name.

## Maintainers: product release attribution

The product export and npm package leak checks share a narrow attribution policy.
Only the approved exact author values in the package, Claude marketplace and
Claude Code, Codex and Hermes plugin author fields, plus the exact `LICENSE`
copyright line, are allowed to match private deny terms. The same text elsewhere
still fails; entire files are never exempted for attribution. These allowances
do not apply to exported Skill Packs. Private paths, emails and secrets remain
checked in the original bytes, and a rejected product export leaves no partial tree.

If release attribution fails, restore the reviewed value and location rather than
removing deny terms. Invalid JSON or repeated attribution values receive no
allowance. Keep private terms out of reports; use a synthetic example. See
[Release to npm](../how-to/release-to-npm.md) for the maintainer checks.
