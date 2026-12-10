---
title: Organize Skills with tags
description: Reuse workspace tags or create new tags in one reviewed single or bulk change.
navigation:
  group: How-To
  order: 40
---

# Organize Skills with tags

In Skills, choose **Edit tags** for one Skill or a selection. Type to filter
existing tags, ordered by usage. Select a suggestion or press Enter on the
create option to add a new tag. For a selection, **Add to all** applies the
chosen tags to every row. Review the changes before confirming.

Tags are saved in `provenance_meta.labels` in each Skill's manifest. They do
not change installations. The Tags filter lists the workspace vocabulary with
the number of Skills using each tag, including Skills outside the current page.
Large vocabularies use a scrolling, virtualized suggestion menu.

For a reviewed bulk change in any shell, save the following JSON in a
temporary file named `tag map.json` in the workspace folder's parent directory.
Replace the example names with governed Skills. An empty list clears a Skill's
tags.

```json
{"example-a":["Design","review"],"example-b":[]}
```

Run these commands from the workspace. Review every Skill and its final
tags in the preview, then replace `PLAN_REF` with the returned value. Delete
the temporary file after applying the plan.

```text
pitbox provenance set --labels-map-file "../tag map.json" --json
pitbox provenance set --labels-map-file "../tag map.json" --yes --expect PLAN_REF --json
```

Use an absolute path or a path relative to the current directory. Pitbox accepts
an unlinked regular file up to 1 MiB, encoded as UTF-8 (optional byte order mark)
or UTF-16 LE/BE with a byte order mark. Each plan can cover up to 600 Skills.
If a Skill appears more than once as a JSON key, its last entry wins. If the
resulting plan changes before apply, preview it again.
If the same command sets other provenance fields, review those fields in the
preview too. The plan reference covers them along with the tags.

On POSIX shells you can also pass the JSON inline:

```bash
pitbox provenance set --labels-map '{"example-a":["Design","review"],"example-b":["design"]}' --json
pitbox provenance set --labels-map '{"example-a":["Design","review"],"example-b":["design"]}' --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
pitbox registry report --json
```

Both surfaces trim whitespace, normalize Unicode to NFC (so composed and
decomposed accents match), and compare tags without case sensitivity. Existing
workspace spelling wins; within a new bulk change the first spelling wins.
When reading older mixed-case manifests, registry name order resolves the first
spelling deterministically. Existing manifests are changed only when edited.
Each Skill contributes at most one use per tag. Counts come from registry rows;
there is no separate tag file.

The registry JSON response and `registry/install-status.json` include
`tag_vocabulary: [{"label":"Design","count":2}]`. MCP `registry_status` returns
the entire snapshot vocabulary even when its Skill-name filter is used.
MCP registry and detail reads use current workspace files and installed copies; no report refresh is needed after tag edits.

## Troubleshooting

- **Invalid tag:** use at most 40 letters, digits, spaces, `_`, `.`, `/` or `-`,
  starting with a letter or digit. Commas are unsupported.
- **`labels-map-encoding`:** save the JSON as UTF-8 and preview again. Windows
  PowerShell 5.1 can write a supported file with `Set-Content -Encoding UTF8`.
- **Too many tags:** each Skill allows at most 20 tags. Bulk Add to all validates
  every row before changing the draft; remove tags or reduce the addition.
- **Missing suggestions or old counts:** refresh Skills, or regenerate the CLI
  registry snapshot. Counts describe the saved workspace, not unsaved edits.

See [Commands](../reference/commands.md), [Local UI](use-the-local-ui.md),
and [Capabilities](../capabilities.md).
