---
title: Edit a Skill
description: Review and save bounded text changes with a diff, security scan and patch version bump.
navigation:
  group: Reference
  order: 70
---

# Edit a Skill

Edit an existing text file in a governed Skill without changing its lifecycle or installed copies. Links, binary files and files larger than 256 KiB are read-only. Files must be valid UTF-8. No new dependency or editor service is needed.

```bash
pitbox edit your-skill --file references/guide.md --content-file ./guide-next.md --json
# replace PLAN_REF with the value printed above
pitbox edit your-skill --file references/guide.md --content-file ./guide-next.md --require-plan --expect PLAN_REF --yes --json
```

The first command only previews. Review the unified diff, the security scan and the old/new versions. Keep the proposal file unchanged and copy `data.plan_ref` into the second command. Every save needs `--yes --expect PLAN_REF`, including terminal saves. The plan covers the current bundle, proposed bytes, file path and any findings override reason. A changed proposal or bundle invalidates it.

Each edit reuses one workspace inventory while preparing the change under the action lock, reducing repeated scans for large collections. Full workspace hashing is retained. Before saving, Pitbox freshly resolves the Skill's identity and rechecks the selected bundle's paths and bytes; changes made by an external writer during preparation still block the save. This inventory is not reused between commands, and registry refresh after saving is unchanged.

Pitbox resolves the physical path of its own newly created temporary preparation directory before checking the proposed edit. This supports operating-system temporary-directory aliases, including macOS's `/var` alias. Links and hard links in proposals and Skill bundles remain blocked.

To edit only the `description` frontmatter field (the trigger text):

```bash
pitbox edit your-skill --description 'Use when reviewing a local project.' --json
# replace PLAN_REF with the value printed above
pitbox edit your-skill --description 'Use when reviewing a local project.' --expect PLAN_REF --yes --json
```

Pitbox increments the patch part of `skill.yaml`'s version and `SKILL.md`'s `metadata.version` when that field exists. Manifest text is editable too, but its name and lifecycle must stay unchanged; Pitbox controls the patch version. A prepared bundle is swapped into place on the same filesystem, rescanned and recorded in the local operations log. Installed copies are untouched. Review a separate `sync` for the targets already installed when you want to roll out the edit.

High scan findings block the change. After reviewing them, you can repeat both commands with `--allow-findings 'Reason for accepting these findings'`. The reason participates in the plan and is recorded with the operation. A static scan cannot prove that instructions are safe or useful.

The local UI uses the same command and stores temporary proposal bytes under `registry/_edits/`, deleting each proposal after the CLI call. They are never ingestion sources. It offers a second reviewed sync for installed targets after a successful save.

## Troubleshooting

- **Workspace busy / another action is running:** wait for the current action to finish, then retry the preview. Workspace inventory and live MCP reads share the action lock during a directory replacement, so a temporary gap is never reported as a current empty inventory. MCP detail/status responses mark a refused read as stale. Edit preparation and saving use the same lock; sync checks its preview again under the lock before copying the source.
- **Bundle changed meanwhile:** a file or directory disappeared or was replaced during hashing. Preview again after the writer finishes; a missing bundle is not treated as an empty bundle.
- **Plan changed:** preview again after changing the file or proposal; never reuse an old reference.
- **Only bounded text files can be edited:** choose a regular UTF-8 file within 256 KiB. Executable/image formats and binary content are read-only.
- **High findings:** review the findings before supplying an explicit override reason through the CLI. The UI shows the blocked scan and diff with confirmation disabled.
- **Invalid bundle-relative file path:** use a path such as `references/guide.md`, without absolute paths, parent traversal or links.
- **No rollout offered:** no supported installed target was detected. Activate Skills in Inbox before installing them.

Related: [Local UI](../how-to/use-the-local-ui.md), [JSON contract](json-contract.md), [Security scan](../guide/security-scan.md), [Sync Skills](../how-to/sync-skills.md).
