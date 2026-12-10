---
title: Choose an import name and find its source
description: Select one source unit, review a full target name, resolve workspace conflicts, and filter Skills by their recorded repository.
navigation:
  group: How-To
  order: 30
---

# Choose an import name and find its source

In **Inbox → Add a source**, paste a supported source link and expand **Advanced** if needed. It starts closed and opens for existing values or name errors. **Skill to import** optionally selects one original unit, using the existing CLI `--skill` option. **Target name** optionally sets that unit's complete workspace name, using `--rename`. Their information buttons explain the optional fields. For a prefix, enter the resulting full name, such as `team-your-skill`.

Choose **Review import**. The dialog repeats the selection and target name beside the CLI plan and scan findings. Uploaded ZIP and `.skill` files use the same dialog: change the selection or target name there, then choose **Review import** again. Changing either field discards the earlier confirmation. Cancel discards the preview; only **Confirm changes** applies its reviewed plan.

For an archive, drop one ZIP or `.skill` file into the upload area and choose **Upload and review**. Advanced choices carry into that preview too. Files over 10 MiB are refused in the browser; see the [server and extraction limits](../reference/local-workflows.md#upload-and-archive-limits) before preparing a large archive.

Names use lowercase letters and digits separated by single hyphens, with at most 128 characters. Blank optional fields keep the source's original selection or name. A target name requires exactly one selected source unit. For example, the equivalent CLI preview is:

```bash
pitbox ingest-from https://github.com/example/your-repo --skill your-skill --rename team-your-skill --require-plan --json
```

The imported Skill retains its upstream name, path, repository and revision when the source supplies them. Its workspace name changes; upstream identity remains available for source tracking. This does not rename a Skill already in the workspace, recursively rename a Bundle, or rename its nested Skills.

## Resolve a workspace conflict

Duplicate-name errors link to the existing **workspace** Skill. The dialog counts source units separately from conflicting names and lists at most 20 validated root/member conflicts. Additional conflicts are counted but omitted from the list. These links do not assert that a Skill is installed in an agent.

Open the existing entry, choose a different source unit, or change the target name and request a new preview. A member collision still blocks its whole unit: renaming the root does not rename members. Choose another unit or resolve the source names separately. The UI never overwrites an existing entry or retries a mutation automatically.

## Find Skills from a repository

On **Skills**, use **Filters → Source** to filter the loaded registry rows. Choose a repository such as `example/your-repo`, or `ZIP archive`, `Local copy` or `Local folder`. This filter combines with the existing search and filters without changing CLI search ranking. **Clear source filter** removes it and resets pagination.

Enable **Columns → Source** to see where each Skill came from. The Skill reader also shows **Source** and offers **Find Skills from this source** when a remote URL is recorded. Displayed links and filter text omit URL credentials, query strings and fragments. GitHub repository links use their recorded owner/repository identity, including when the original URL named a subfolder.

ZIP imports remain labelled as archives. Adopted local copies with no recorded remote URL say **Local copy · repository unknown**; no provider is guessed. Missing provenance says **Source not recorded**. Local source paths are not shown in this view.

## Troubleshooting

- **Invalid name:** correct the spelling or length. A name-format error is separate from an existing-name conflict.
- **More than one unit with a target name:** select one original unit, then preview again.
- **Member conflict:** choose another unit; a root target name cannot repair member names.
- **Workspace busy:** wait for the other operation, then request a new preview. No write is retried automatically.
- **Plan or source changed:** review a fresh preview before confirming. The old reference cannot authorize a different name or selection.
- **No source-filter results:** clear the filter or use the recorded repository rather than the renamed workspace name. Missing origins must be recorded separately; the filter cannot recover them.

Related: [Use the local UI](use-the-local-ui.md), [Security scan](../guide/security-scan.md), [JSON plan contract](../reference/json-contract.md), and [Troubleshooting](troubleshoot.md).
