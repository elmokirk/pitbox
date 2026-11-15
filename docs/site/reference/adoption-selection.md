---
title: Select installed sources
description: Review installed candidate units and name conflicts, then stage exactly the sources you select.
navigation:
  group: Reference
  order: 50
---

# Select installed sources

Adoption copies installed Skills into `skills/in-progress` as private candidates.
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
**Bring installed Skills** button opens the same selection dialog.

1. Wait for the catalog. **Not scanned yet** means discovery has finished,
   but the normalized content scan has not run. An incomplete catalog blocks review.
2. Nothing starts selected. Choose **Select conflict-free units** to add units
   with identical copies and no invalid sources or name conflicts, or tick units
   individually. The bulk button excludes differing copies and every participant
   in a root/member name collision, including names in alternate copies. It keeps
   your selected units, manual checkbox exclusions and source choices; it never
   chooses a collision winner. Tick an excluded unit individually to include it.
   Nested members stay with their bundle. Workspace name collisions and invalid
   sources stay visible and cannot be selected. Resolve candidate conflicts by
   leaving one whole unit out.
3. When copies differ, explicitly choose one source. Agent names include their
   logos; the information button shows the local folder in a tooltip.
4. Use **Compare files** to open the existing bounded file comparison. It labels
   both copies and reports known file modification times. Unknown times stay unknown;
   file times never select the source for you.
5. Choose **Review selected Skills**. Review the strict scan findings and the exact
   staged units. High findings block **Confirm changes**. Changing a checkbox or
   source, using bulk selection or clearing the selection discards the old plan;
   request a fresh review. Selection controls are locked during confirmed apply.
6. Choose **Confirm changes** once. The receipt separates selected, adopted and
   deferred whole units and lists deferred names. Cancel before confirmation writes
   nothing. Installed copies remain untouched.

The summary counts whole units, selected units and deferred (unselected) units.
It also counts units still available for bulk selection and undecided unselected
units that need individual review or exclusion. **Clear selection** unticks every
unit and resets checkbox exclusions while keeping source choices. Reloading starts
a fresh selection. Bulk selection fills up to the batch limit shown for this
installation (at most 500 units), in catalog order, retaining existing selections;
beyond that limit, review another batch
after refreshing the catalog. Selecting units is not a safety check: **Not scanned
yet** refers to the pending strict content scan, which runs at review.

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
confirmed CLI batch stages the selected units.

The same dialog opens from **Installations → Not in workspace → Bring installed Skills…**. It displays the full catalog, without a scope from the installation search or tool filters, and starts with no selected units. Use **Select conflict-free units**, inspect remaining individual decisions, then review and confirm as described above.

## Catalog before content review

```bash
pitbox adopt --all --catalog --json
```

This read-only command lists units before creating normalized copies. A unit is a
root Skill together with all its nested members. `data.units` groups root names;
each unit contains `name`, `divergent` and `sources`. Each source provides:

| Field | Meaning |
| --- | --- |
| `source_id` | Opaque 64-character fingerprint of discovered path, root name, copied bytes and member names; `null` when inspection fails |
| `path`, `harnesses` | Exact local source path and the agents that discover it; folder and frontmatter names can differ |
| `sha256` | Copyable-source fingerprint, including companion files, excluding existing copy exclusions such as `.git` and `node_modules` |
| `names` | Every root/member name, labelled with `role: root` or `member` |
| `conflicts` | `registry-collision` with the existing relative workspace path, or `candidate-collision` with other root units |
| `errors` | Per-source inspection failures; failed units remain visible while other units stay reviewable |
| `scan_status` | `pending`: the catalog has not run the normalized content scan; selection findings are returned separately in `plan` |

`data.catalog_version` is `1`. `data.complete: false` and `discovery_errors` mean
that a harness directory or workspace names could not be fully inspected.
The CLI exits `1` and refuses adoption. Per-source errors alone do not make
discovery incomplete, but prevent selection of that source.

Root and member names support at most 128 characters. An oversized name makes its
whole source invalid with `source_id: null`. The app displays a bounded unsupported-name
label rather than shortening it into a different Skill identity. Valid neighboring
units remain selectable; repair the original source or leave the invalid unit out.
Oversized root names also use bounded labels in deferred-unit preview and receipt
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
exactly one source per root name; other units are explicitly deferred.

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
apply. Strict high findings and unresolved selected root/member collisions refuse
the entire selection. No scan mode is weakened automatically.

After confirmation, Pitbox acquires the workspace write lock, reloads the catalog
and registry, and verifies selected IDs, hashes, names, template and scan mode.
Changed sources, invalid paths, unavailable IDs or changed registry manifests
require a fresh preview. Selected sources are copied into isolated verified
snapshots. One existing batch staging call writes the selected set; a caught staging
error rolls back that call's staged units and ledger entries. This is not a crash
transaction across all files. Derived registry refresh failures are reported as
warnings after canonical staging.

Temporary-copy cleanup attempts every owned copy and always releases the action
lock. A cleanup failure does not replace the original staging error. After successful
staging, the receipt still reports the adopted units and includes a separate
`adoption-cleanup-failed` warning. Cleanup diagnostics also appear on stderr. A
temporary copy can remain if the operating system refuses deletion; check temporary
folder access and the receipt before retrying. Do not repeat an adoption that succeeded.

Receipts separate `selected`, `adopted`, `deferred`, `skipped` and `remaining`.
These count units, not member names. `deferred` counts excluded root units, not
alternate copies of a selected root. A preview has no adoption actions; unresolved
selection is never reported as successful apply.

## Existing batch behavior

`pitbox adopt --all` remains available without a selection. It collapses identical
copies, skips divergent/governed/invalid/conflicting units with reasons, and stages
at most 500 units. Its plan binds occupied registry names, preserving the existing
`init --adopt all` flow; explicit selection additionally binds registry manifest
hashes. Inspect `skipped` and `remaining`; applying only blocked candidates fails.
Use the catalog and `--sources` to resolve a subset deliberately.

## Troubleshooting

- Parent-folder aliases, including macOS temporary paths through `/var`, are
  supported. A Skill folder that is itself a symlink or junction remains invalid;
  choose its ordinary source directory and request a fresh preview.
- Smaller batch required: untick units until the selection fits the displayed limit,
  review and confirm once, then reload for another batch. A longer Windows package
  path can reduce the limit; selection is refused before scanning, not split on apply.
- `adoption-cleanup-failed`: check temporary-folder permissions or files held open
  by another program. Use the receipt to distinguish successful staging from failure;
  cleanup trouble alone is not a reason to repeat the write.
- `discovery-incomplete`: repair the named harness/registry access problem, then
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
