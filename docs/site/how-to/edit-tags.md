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

The CLI supports the same reviewed bulk change:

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
- **Too many tags:** each Skill allows at most 20 tags. Bulk Add to all validates
  every row before changing the draft; remove tags or reduce the addition.
- **Missing suggestions or old counts:** refresh Skills, or regenerate the CLI
  registry snapshot. Counts describe the saved workspace, not unsaved edits.

See [Commands](../reference/commands.md), [Local UI](use-the-local-ui.md),
and [Capabilities](../capabilities.md).
