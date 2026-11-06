---
title: Skill Lifecycle
description: "Review, stage, activate, sync, update, and deactivate a skill."
navigation:
  group: Guide
  order: 2
---

# Skill Lifecycle

> From source to production: how a skill moves through Pitbox.

## The full journey

```
 SOURCE                    REGISTRY                    HARNESS
───────                  ─────────                   ────────
 GitHub/npx/ZIP/path  →   ingest-from      →   in-progress
                          adopt --path         (staged)
                                                  │ owner review and activation
                                                  ▼
                                               active → sync → harness install
                                                 │
                                            deactivate
                                                 │
                                                 ▼
                                            in-progress again
                                            (registry keeps it)
```

## What the statuses mean

| Status in the UI | CLI value | Meaning | What you can do |
|---|---|---|---|
| **Active** (green) | `active` | Reviewed and ready. | Install it in agents, turn it off, add it to a Pack. |
| **Staged for review** (blue) | `in-progress` | In your workspace, not installed anywhere. New imports land here, and turned-off Skills return here. | Read it and its scan findings, then **Review activation**. |
| **Retired** (red) | `deprecated` | Manually marked deprecated. Pitbox keeps the files and blocks new installs; existing copies may remain. | Inspect and remove any remaining copies under Installations. |

**Turn off** returns an Active Skill to **Staged for review** (`in-progress`). It never sets `deprecated`. The Retired badge appears only for manually deprecated Skills.

Staged Skills cannot be installed or turned off, because there is nothing installed yet. If a selection mixes active and staged Skills, **Install in agents** and **Turn off in all agents** stay disabled and name the staged ones. Activate them first, or leave them out of the selection.

## Stage 1: Ingest

```bash
pitbox ingest-from "npx skills add <owner>/<repo>"
```

- Accepts: `npx` command, GitHub URL, `owner/repo`, local path, ZIP, `.skill`
- Library subdirectory detection: if the source has a `skills/` folder with N sub-skills, each is staged individually
- Partial staging skips collisions with a warning; use `--strict` to abort instead.
- Provenance is set automatically: `layer: external`, `origin: github|zip|directory`, `origin_url`, `origin_ref` (commit SHA)

## Stage 2: Govern

```bash
pitbox metadata-sync --all --yes
pitbox registry build --with-libraries
```

Updates the registry matrix and generates `LIBRARIES.md`. Staged skills have:
- `skill.yaml` with full governance metadata
- Provenance: `layer`, `origin`, `origin_url`, `version`
- Lifecycle: `in-progress`

## Stage 3: Review, activate, and sync

Review staged source, provenance, and version before moving a skill into the active lifecycle through workspace governance. `metadata-sync` and `registry build` do not promote it. Once active, sync it explicitly:

```bash
pitbox sync <skill> --target <harness> --yes
pitbox sync-all --yes
pitbox library install <library>
```

The skill is copied into its verified global destination. Claude Code has its own folder; Codex, Cursor, GitHub Copilot, OpenCode and Pi share ~/.agents/skills, so Pitbox switches them on and off together. Pi reads General agents (`~/.agents/skills`) natively; its own folder is optional and only for Pi-only Skills; see [Shared folder or the agent's own folder](../how-to/install-targets.md#shared-folder-or-the-agents-own-folder).
`library install --json` plans each member and target separately. It never overwrites an existing copy with a different installable bundle or a legacy-only installation; review those conflicts with `harness audit` or the update flow first.

## Stage 4: Update

```bash
# Check what changed
pitbox update <skill> --check

# Apply with diff + snapshot rollback
pitbox update <skill> --from <github-url> --bump patch
```

The update flow:
1. Fetches the new source
2. Computes a BLOB-SET diff (file-level, content-hashed)
3. Shows a conflict matrix (Q1-Q7: what to do with added/changed/removed files)
4. Creates a snapshot before applying (rollback via `--restore-snapshot`)
5. Bumps the version (SemVer: patch/minor/major)

For a library member rename, edit each member's `name` in `skill.yaml` and `SKILL.md`, bump its version and run `pitbox validate`. The approved operation stages a candidate, bumps member/root versions, validates it and retains a snapshot. Router prose and references are not rewritten automatically; inspect them before re-syncing the bundle.

## Stage 5: Deactivate

```bash
pitbox deactivate <skill> --json
pitbox deactivate <skill> --yes
```

The global operation removes verifiable harness copies first. Only after removal succeeds does lifecycle flip to `in-progress`; the Registry keeps the Skill. An installer failure leaves lifecycle unchanged for inspection. Existing `_disabled-` directories, invalid or legacy-only copies, and same-name installations outside declared targets block deactivation rather than being deleted blindly.

For a **single, separate** harness, `pitbox deactivate <skill> --harness claude-code --json` previews a temporary unsync. After `--yes`, lifecycle stays `active`; a later `sync-all` may reinstall that copy. Codex, Cursor, GitHub Copilot, OpenCode and Pi share the universal directory. Use `pitbox deactivate <skill> --harness agents` to preview removal for that whole group; a single-member removal is refused with `shared-destination`. Pi reads General agents (`~/.agents/skills`) natively; its own folder is optional and only for Pi-only Skills; see [Shared folder or the agent's own folder](../how-to/install-targets.md#shared-folder-or-the-agents-own-folder).

## Stage 6: Audit

```bash
pitbox harness audit --json
```

Detects `behind`, `ahead`, `content`, `broken`, and `renamed-away` states for installed copies. The audit also reports router checks for library bundles. It does not install skills into remote MCP clients.

## Related pages

- [Core concepts](./core-concepts.md) for the registry model.
- [Commands](../reference/commands.md) for CLI flags.
- [Troubleshooting](../how-to/troubleshoot.md) for known issues.
