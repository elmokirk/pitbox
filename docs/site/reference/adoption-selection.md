---
title: Select installed sources
description: Review installed Skills and name conflicts, then import exactly the sources you select.
navigation:
  group: Reference
  order: 50
---

# Select installed sources

Adoption copies installed Skills into `skills/inbox` as private Skills.
Every installed source stays intact. Activation and installation are separate actions.

Adopted Skills have no known upstream source, so **Check for updates** / `pitbox update --all` skips them until you record a verified source URL and commit as described below.

## Record a verified upstream source

First verify the original GitHub repository, exact Skill folder and full commit corresponding to the adopted content. Adoption cannot infer this from installed files; do not treat an arbitrary link in Skill prose as verified provenance. If the source is unknown, leave it unknown.

For a known source, replace the example URL and `FULL_COMMIT_SHA` with that verified GitHub location and full commit, and `your-skill` with the governed name. A Skill in a repository subfolder needs its exact `https://github.com/<owner>/<repo>/tree/<branch>/<skill-folder>` URL:

<!-- e2e:adopted-provenance -->
```bash
pitbox provenance set your-skill --url https://github.com/example/skills --ref FULL_COMMIT_SHA --json
pitbox provenance set your-skill --url https://github.com/example/skills --ref FULL_COMMIT_SHA --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
```

Use the first preview's `data.plan_ref` for `PLAN_REF`. This records source metadata; it does not fetch, replace content or establish trust. An eligible external Skill with a supported GitHub source can then participate in `pitbox update --all --check --json`; review that check before any update. See [Update all](update-all.md), [Local workflows](local-workflows.md) and [Troubleshooting](../how-to/troubleshoot.md).

## Select sources in the app

Open **Skills → Inventory actions → Bring installed Skills**. The first-run
**Bring installed Skills** button opens the same import page.

1. Wait for **Reading installed Skills**; elapsed seconds show the actual wait.
2. In **Review**, search, filter or sort the table. **Select all ready** selects eligible whole units up to the server batch limit. Invalid sources and shared names are blocked. Line-ending-only copies show **Same content**.
3. **Select newest** asks for the conflict count before using catalog hints. **Clear selection** undoes the selection. Timestamps never classify content differences.
4. In **Resolve**, choose a content conflict, inspect changed files and compare copies. **Use this copy** records an explicit choice. Source folders appear in tooltips.
5. **Review selected Skills** shows **Confirm import**. The preview includes severity totals and a summary of the High findings.
6. **Add to Inbox** applies only the reviewed plan. When High findings are present, use **Accept High findings** in the confirmation. Installed copies stay untouched.

If no receipt arrives after a timeout or lost response, the outcome is **unknown**.
Refresh inventory and inspect the current state before another review; the app
does not retry adoption automatically. A malformed or incomplete receipt is not
reported as success.

The app sends only catalog source IDs, with a limit of 500 unique IDs. On Windows,
the app calculates a potentially smaller limit from the Node executable and package
paths, reserving the complete confirmation command, quotes and terminating character
within the 32,767-character process limit. The catalog's `selection_limit` drives
both bulk and manual selection. Too many selected units block review before any
content scan, with a smaller-batch instruction. Confirmed writes are never silently
split: finish one reviewed batch, reload the catalog, then select the next one. It never
accepts a browser-supplied source path for this flow. Comparisons resolve fresh IDs
on the server and reuse audited realpath checks. If the installed folder name differs
from the Skill name, comparison refuses with guidance to inspect the source locally
or choose another copy. That refusal does not bypass the path checks or rename files.

For maintainers, the local read routes are `GET /api/adoption/catalog` (no query)
and `GET /api/adoption/compare?sourceId=ID&baseId=ID` (base optional, same root).
The existing preview/execute routes accept `{kind: "adoptSelected", sourceIds: [...]}`;
the execute body also requires the reviewed `plan_ref`. Local/same-origin checks
are unchanged. The catalog and comparisons read installed sources; only the
confirmed CLI batch imports the selected units into Inbox.

The same page opens from **Installations → Not in workspace → Bring installed Skills…**. It displays the full catalog, without a scope from the installation search or tool filters, and starts with no selected units. Use **Select all ready**, inspect remaining individual decisions, then review and confirm as described above.

Confirmation records an `adopt --all` operation. The local UI shows how many Skills it has processed and an estimated time remaining when available. **Stop import** finishes the current Skill and keeps completed imports. The receipt lists each Skill and its result, including Skills that were not added after cancellation. Blocked Skills appear first, followed by Skills added with accepted High findings. Filter by status or use **Show more Skills** to see additional results. See [the local UI how-to](../how-to/use-the-local-ui.md#review-imports-and-requests).

## Catalog before content review

```bash
pitbox adopt --all --catalog --json
```

This read-only command lists units before creating normalized copies. A unit is a
root Skill together with all its nested members. `data.units` groups root names;
each unit contains `name`, `divergent` and `sources`. Each source provides:

| Field | Meaning |
| --- | --- |
| `source_id` | Opaque 64-character selection fingerprint of discovered path, root name, copied bytes and member names; `null` when inspection fails. For the Source grouping key, see [Source provenance](source-provenance.md#source-key) |
| `path`, `harnesses` | Exact local source path and the agents that discover it; folder and frontmatter names can differ |
| `sha256` | Copyable-source fingerprint, including companion files, excluding existing copy exclusions such as `.git` and `node_modules` |
| `names` | Every root/member name, labelled with `role: root` or `member` |
| `conflicts` | `registry-collision` with the existing relative workspace path, or `candidate-collision` with other root units |
| `errors` | Per-source inspection failures; failed units remain visible while other units stay reviewable |
| `scan_status` | `pending`: the catalog has not run the normalized content scan; selection findings are returned separately in `plan` |

`data.catalog_version` is `1`. `data.complete: false` and `discovery_errors` mean
that an agent directory or workspace names could not be fully inspected.
The CLI exits `1` and refuses adoption. Per-source errors alone do not make
discovery incomplete, but prevent selection of that source.

Root and member names support at most 128 characters. An oversized name makes its
whole source invalid with `source_id: null`. The app displays a bounded unsupported-name
label rather than shortening it into a different Skill identity. Valid neighboring
units remain selectable; repair the original source or leave the invalid unit out.
Oversized root names also use bounded labels in excluded-unit preview and receipt
rows. The original identity remains bound to the CLI plan; labels never authorize a source.

A collision can involve a bundle member even when its root name is unique.
Exclude one of the conflicting units. A root rename cannot resolve a member
collision; this command offers no rename, member extraction or overwrite.

## Preview and confirm an explicit set

Compare divergent copies before choosing a source. Use the existing copy comparison
in the local app; for governed Skills, the CLI also supports [`pitbox diff`](diff.md).
Modification times describe files on disk; they do not prove installation time,
authority or which copy should win. Pitbox never chooses a divergent source automatically.

Replace `SOURCE_ID_A,SOURCE_ID_B` with two `source_id` values from the catalog.
Supply one comma-separated argument, without spaces or empty elements. Select
exactly one source per root name; other units are explicitly left out.

```bash
pitbox adopt --all --sources SOURCE_ID_A,SOURCE_ID_B --strict --require-plan --json
# replace PLAN_REF with the value printed above
pitbox adopt --all --sources SOURCE_ID_A,SOURCE_ID_B --strict --require-plan --expect PLAN_REF --yes --json
```

Replace `PLAN_REF` with `data.plan_ref` from the selection preview. The preview
normalizes and scans only selected sources and returns file/line findings in
`plan`. A catalog is not this preview. `--sources` accepts 1–500 distinct IDs, not
paths or root names. `--yes` requires `--expect`; terminal confirmation is also
bound to its immediately reviewed plan. Keep identical scan options on preview and
apply. Unaccepted High findings in strict intake and unresolved selected root/member collisions refuse
the entire selection. No scan mode is weakened automatically.

After confirmation, Pitbox acquires the workspace write lock, reloads the catalog
and registry, and verifies selected IDs, hashes, names, template and scan mode.
Changed sources, invalid paths, unavailable IDs or changed registry manifests
require a fresh preview. Selected sources are copied into isolated verified
snapshots. One batch writes the selected set to Inbox. A caught import
error rolls back the Inbox units written by that batch and ledger entries. This is not a crash
transaction across all files. Derived registry refresh failures are reported as
warnings after the Inbox write.

Temporary-copy cleanup attempts every owned copy and always releases the action
lock. A cleanup failure does not replace the original import error. After a successful
import, the receipt still reports the adopted units and includes a separate
`adoption-cleanup-failed` warning. Cleanup diagnostics also appear on stderr. A
temporary copy can remain if the operating system refuses deletion; check temporary
folder access and the receipt before retrying. Do not repeat an adoption that succeeded.

Receipts separate `selected`, `adopted`, `deferred`, `skipped` and `remaining`.
These count units, not member names. `deferred` counts excluded root units, not
alternate copies of a selected root. A preview has no adoption actions; unresolved
selection is never reported as successful apply.

## Existing batch behavior

`pitbox adopt --all` remains available without a selection. It collapses identical
copies, skips divergent/governed/invalid/conflicting units with reasons, and imports
at most 500 units. Its plan binds occupied registry names, preserving the existing
`init --adopt all` flow; explicit selection additionally binds registry manifest
hashes. Inspect `skipped` and `remaining`; applying only blocked Skills fails.
Use the catalog and `--sources` to resolve a subset deliberately.

## Troubleshooting

- Parent-folder aliases, including macOS temporary paths through `/var`, are
  supported. A Skill folder that is itself a symlink or junction remains invalid;
  choose its ordinary source directory and request a fresh preview.
- Smaller batch required: untick units until the selection fits the displayed limit,
  review and confirm once, then reload for another batch. A longer Windows package
  path can reduce the limit; selection is refused before scanning, not split on apply.
- `adoption-cleanup-failed`: check temporary-folder permissions or files held open
  by another program. Use the receipt to distinguish a successful import from failure;
  cleanup trouble alone is not a reason to repeat the write.
- `discovery-incomplete`: repair the named agent folder or registry access problem, then
  request a new catalog. An incomplete list cannot authorize a write.
- `selection-conflict`: inspect root/member conflict rows and leave conflicting
  units out of the selection. Keep the existing governed Skill.
- Changed/unavailable source or plan: refresh the catalog, review the selected
  source again and obtain a new `plan_ref`. Do not reuse an old ID or reference.
- Invalid source: repair missing descriptions, malformed frontmatter, scan limits
  or linked entries, or exclude that source. Root/member names over 128 characters
  also invalidate the whole source; the bounded label is not a rename. Strict findings need source review
  and correction; retrying does not change the scanner.

Windows 8.3 short paths returned by the local audit are supported when comparing
copies. Comparison still requires a fresh audited path; arbitrary paths and
folder/name mismatches remain refused.

## Related pages

- [Create a workspace](../getting-started/create-a-workspace.md)
- [Compare copies](diff.md)
- [Security scan](../guide/security-scan.md)
- [Troubleshooting](../how-to/troubleshoot.md#ingest--adopt)
- [JSON contract](json-contract.md)

## Content classification

Run `pitbox adopt --all --catalog --json` to review copies before importing. Catalog version 1 gains additive fields: `state` is `identical`, `line-endings-only`, or `content-differs`. Only the last sets `divergent: true`; the other states automatically choose the first source in alphabetical path order. Timestamps never decide content identity. Invalid sources remain blocked by their errors.

Conflicts include one English `difference` sentence (copy numbers follow source order), `changed_files` (up to 50 path/kind entries), and `changed_files_total`. Differences are relative to Copy 1; line counts come from the bounded comparison engine and may be unavailable for large or binary files. `newest` marks exactly one conflicting source, using latest file modification time, then most shared agents, then alphabetical path. This is only a hint. Exact-byte `sha256` and `source_id` remain unchanged: even a line-ending edit invalidates the old selection and plan reference.




Catalog line totals use the changed middle after a common prefix and suffix; they are conservative counts rather than a minimal edit script. Copy N remains relative to Copy 1. Full comparison is available in Resolve. Catalog summaries expire after three seconds; requested pair results are bounded to 64 entries and keyed by source fingerprints. Every comparison rechecks the selected source bytes, including cache hits. Identical concurrent requests share work, and the server runs at most two CLI processes. Leaving a comparison cancels its CLI request.



## Review in the app

Open Bring installed Skills from Skills. Select ready Skills, or resolve differing copies. Select newest can be undone until the next selection change. Clear selection also forgets choices for differing copies.

The changed-file list appears immediately. The full diff loads automatically for the viewed pair; Cancel stops that request. Copy tabs identify the chosen copy.


Repair any blocked source and reload the catalog, or leave the affected Skill out of the selection.

See [Capabilities](../capabilities.md), [Getting started](../getting-started/quickstart.md), and [Installation review](commands.md).

### Source finding codes

Catalog `errors[].code` preserves source reasons, including `invalid-frontmatter`, `invalid-name`, `duplicate-unit-name`, `source-unreadable`, `unavailable-source`, and `invalid-source`. Messages are short and path-free. Repair that source or leave the whole unit unselected; reload the catalog before trying again.

Ready means selectable. The scan checks known patterns only and is not a safety verdict. High findings remain visible for unchanged sources during this import session, including after Import more. Select all ready excludes these sources.

Resolve lists all content conflicts. Opening a conflict does not select the Skill. Use this copy selects both the copy and the Skill. Clear selection removes conflict decisions. High findings are remembered for unchanged source IDs for this browser session; remembered High rows are left out of bulk selection. Decided badges and the status filter reflect the chosen copy. Undo Select newest restores previous choices, selections and explicit omissions.

If Pitbox cannot verify a result after a lost response, pending rows show **Outcome unknown**. Use **Check Skills** to verify what reached the Inbox before starting a new review. A partial result retains confirmed items.

### Comparison recovery

A comparison has one 60-second deadline including queue time. A timeout returns 504; retry the comparison. Cancellation returns 499. A verified source fingerprint mismatch returns 409; reload the catalog before choosing again. Other worker failures return a path-free 500 response and log diagnostics on the server. Workers have a 128 MB old-generation heap limit.

CLI processes that survive termination retain their capacity slot until they close. The server logs a quarantine notice once after the termination grace period; if capacity remains unavailable, inspect local server diagnostics and restart the server after resolving the surviving process. Output is drained without retaining additional bytes after cancellation or an output limit. Catalog finding codes remain stable; the UI owns their reason texts. No-base comparisons verify source bytes before the audited diff without computing a discarded diff.


The comparison always uses Copy 1 as the left-hand base and the other copy on the right, matching the catalog line counts. Viewing Copy 1 explicitly compares it with Copy 2.

Imported Skills go to Inbox for review. Activate the ones you want agents to use from Skills. Installed-copy differences can remain when you chose another copy; review them on Installations. Busy and comparison-timeout responses keep the server explanation visible so you can retry appropriately.

Invalid or unavailable comparison selections and folder/name mismatches return 422: inspect the server explanation and choose a valid copy. Only a verified fingerprint mismatch returns 409 with the reload-catalog hint.

Select newest applies only to undecided conflicts and preserves previous choices. Undo restores selection, choices and left-out units. Clear selection forgets all conflict choices. Import defaults to attention order (High, Blocked, Needs decision, Ready, In workspace), then name; the sort control remains available. High memory stores only bounded source IDs, counts and short labels in this browser session; it can only add caution. The CLI strict gate remains authoritative.

## Review findings before adding to Inbox

Choose **Review selected Skills** to see the confirmation. Open **Review findings** to read redacted excerpts and filter by Skill or severity. For a repeated excerpt, open **Found in N files** to see its file names and line numbers. Use **+N more High findings** or the corresponding count for other severities to load the remaining locations and findings before accepting. Select **Leave out** to remove a whole Skill from the selection. **Accept High findings** adds the reviewed Skills to the Inbox and records acceptance for those bytes. Consider the risks shown for the finding types before activating the Skills. The result offers **View Inbox** and **Import more**. If a copy changes before or during review, choose **Reload catalog** and review it again.

On the CLI, add `--accept-findings` to both the preview and the confirmed
`pitbox adopt` command. It records explicit High-finding acceptance for the
reviewed bytes and stages the selection in the Inbox.

Accepting High findings covers every file in the reviewed Skill. If you change
or add any file, even a cache file, review and accept the findings again when
adding the current Skill to the Inbox. A sync preview may keep the same plan
reference when the target skips that cache file. Installation still requires
acceptance for the full Skill.
