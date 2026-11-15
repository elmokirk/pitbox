---
title: Compare Skill copies
description: Inspect workspace and installed Skill files with a bounded read-only diff.
navigation:
  group: Reference
  order: 60
---

# Compare Skill copies

Use this before deciding which copy to keep when an installed Skill differs from your workspace:

```bash
pitbox diff your-skill --target agents --json
pitbox diff your-skill --target claude-code
pitbox diff your-skill --target pi
pitbox diff your-skill --path /path/to/installed/your-skill --json
```

Choose exactly one of `--target` or `--path`. Target IDs select the same folders as explicit `sync --target`: `claude-code`, `agents`, `pi`, `opencode`, `cursor` and `github-copilot`. In particular, `pi` compares `~/.pi/agent/skills/your-skill`; `opencode`, `cursor` and `github-copilot` also select their own folders. `agents` compares the shared `~/.agents/skills/your-skill` copy, and `codex` is an alias for that shared folder. Claude Code and OpenCode honour their supported config-directory overrides. Unknown IDs fail with the available IDs. A path must contain `SKILL.md`. Links, junctions and hard-linked files are refused. No files, scan receipts or operation logs are written.

The workspace is the old side; the compared copy is the new side. Thus `added` means present only in the compared copy, and `removed` means present only in the workspace. Managed `skill.yaml`, `.gitkeep`, Python bytecode, `.git`, `node_modules` and `__pycache__` are excluded.

`data` contains `skill`, `workspace.path`, `compared.path` (plus `target` for a target), `newer` (`workspace`, `compared` or `null` for equal/unknown), `total_changed_lines`, `counts` and `files`. Newer uses the newest file modification time on each side, not a proof of content ancestry.

Each file has `path`, `status` (`added`, `removed`, `changed`, `same`), `lines_added`, `lines_removed`, `mtime_workspace`, `mtime_compared` and, for changed text, `hunks`. Times are ISO UTC or `null` when absent/unknown. Text files differing only by LF/CRLF line endings have `status: same` and `line_endings_differ: true`; they add no changed files or lines. Binary files have `binary: true` without hunks or line counts. Text above 256 KiB or 2000 lines on either side is listed without hunks and with unknown line counts. The total sums known changed text lines only.

Each file emits at most 400 unified hunk lines; `hunks_truncated` marks partial hunks. Comparison output reserves space for metadata and stays below 512 KiB in UTF-8. `hunks_omitted` marks omitted hunks. Enumeration is bounded to 512 files per side, depth 8 and 4096 entries; `truncated` marks partial trees or file lists. Counts cover inspected files even if the output list is shortened.

For an agent draft, `pitbox requests show <id> --diff --json` returns this shape under `data.diff`. Only proposed paths are compared: existing workspace files not mentioned by the proposal are preserved. Every file is `added` for a new Skill. Proposal modification times are unknown.

## Troubleshooting

The **Bring installed Skills** selection dialog opens this bounded comparison
for ungoverned copies using catalog IDs resolved on the server. Both compared
paths must still pass the existing fresh audit and realpath checks. A folder name
that differs from the Skill name is refused with local inspection guidance;
the app never substitutes an unchecked path. File times are labelled **last modified**,
with unknown values kept unknown. See [selected adoption](adoption-selection.md#select-sources-in-the-app).

- Unknown Skill: adopt it first; the command needs a governed workspace copy.
- Invalid governed Skill: Compare shows an **Invalid workspace Skill** repair state, and `diff` or `harness audit --skill` refuses with the metadata error. Repair the selected `skill.yaml` and mirrored SKILL.md fields, run `pitbox validate`, then retry. This case offers no adoption shortcut and does not replace the global audit snapshot.
- Missing target copy: there is no fallback to another folder. For example, if Pi reads only a shared installation, use `--target agents`. Use audit to locate another copy, then pass its folder with `--path`.
- Partial diff: inspect the noted large files or split the Skill before deciding.
- Changed copy: review the diff, then use the separately reviewed adopt or sync workflow. A diff alone never authorizes an overwrite; sync can still refuse divergent copies.

## Related

- [Selected adoption](adoption-selection.md): catalog ungoverned installed copies, compare them in the app and explicitly select reviewed source IDs for one batch.
- [Requests](../how-to/review-agent-requests.md)
- [JSON contract](./json-contract.md)
- [Sync Skills](../how-to/sync-skills.md)
- [Create a workspace](../getting-started/create-a-workspace.md)

Compare opens immediately with a loading state and checks only the selected Skill. Opening Compare, selecting a copy or loading its diff never rewrites the global audit snapshot. To inspect one Skill from the terminal without writing a snapshot, run `pitbox harness audit --skill your-skill --json`. Use Refresh on Installations for a full workspace audit.
