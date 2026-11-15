---
title: Skill Lifecycle
description: "Review, stage, activate, sync, update, and deactivate a skill."
navigation:
  group: Guide
  order: 20
---

# Skill Lifecycle

> From source to production: how a skill moves through Pitbox.

## The full journey

```mermaid
flowchart LR
  S[GitHub, local folder or archive] --> I[Review import and scan]
  I --> C[Staged workspace source]
  C --> R[Review activation]
  R --> A[Active source]
  A --> P[Review sync]
  P --> H[Agent copies]
  A --> O[Review global deactivation]
  O --> C
```

## What the statuses mean

| Status in the UI | CLI value | Meaning | What you can do |
|---|---|---|---|
| **Active** (green) | `active` | Reviewed and ready. | Install it in agents, turn it off, add it to a Pack. |
| **Staged for review** (blue) | `in-progress` | In your workspace, waiting for your review. Activate before installing anywhere new; previously installed copies (for example through `adopt`) stay as they are. New imports land here, and turned-off Skills return here. | Read it and its scan findings, then **Review activation**, or activate and install together through **Manage in agents**. |
| **Retired** (red) | `deprecated` | Manually marked deprecated. Pitbox keeps the files and blocks new installs; existing copies may remain. | Inspect and remove any remaining copies under Installations. |

**Turn off** returns an Active Skill to **Staged for review** (`in-progress`). It never sets `deprecated`. The Retired badge appears only for manually deprecated Skills.

## Retire a Skill

There is no retirement action in the app or CLI. To keep a Skill's source while preventing new installations:

1. Open `skill.yaml` in the Skill's existing workspace folder and set `lifecycle: deprecated`. Keep the folder where it is; changing this metadata alone needs no behavior version bump.
2. Validate the workspace and rebuild its generated inventory:

<!-- e2e:retire -->
```bash
pitbox validate
pitbox registry build --yes
```

3. Review `git diff`, then commit the changed manifest and projections. Substitute the Skill's actual existing folder:

```bash
git add -- skills/active/meta/your-skill/skill.yaml registry/skills.yaml REPO_MAP.md
git commit -m "Retire your-skill"
```

Retirement does not remove existing agent copies. Inspect them with `pitbox harness audit` and remove each verified target through `pitbox deactivate your-skill --harness <target>` or **Manage in agents**; global deactivation accepts only Active Skills. See [Uninstall](../how-to/uninstall.md#staged-or-retired-skills) for the plan-bound pair, or [Remove a Skill](../how-to/remove-a-skill.md) to delete canonical source too.

In **Manage in agents**, eligible empty cells for staged Skills can be checked. The combined review activates those Skills before installing them. Existing verified copies can be unticked and removed without changing lifecycle, including copies of staged or retired Skills. Linked folders must be managed through their canonical target; undeclared targets and changed, broken or invalid copies are disabled. Global **Turn off** still requires an Active Skill. See [Choose install folders](../how-to/install-targets.md) for target-specific removal.

## Stage 1: Ingest

```bash
pitbox ingest-from "npx skills add <owner>/<repo>"
```

- Accepts: `npx` command, GitHub URL, `owner/repo`, local path, ZIP, `.skill`
- Library subdirectory detection: if the source has a `skills/` folder with N sub-skills, each is staged individually
- Partial staging skips collisions with a warning; use `--strict` to abort instead.
- Provenance is set automatically: `layer: external`, `origin: github|zip|directory`, `origin_url`, `origin_ref` (commit SHA)

## Update metadata

```bash
pitbox metadata-sync --all --yes
pitbox registry build --with-libraries
```

Mirrors manifest metadata into SKILL.md. `registry build --with-libraries` also generates the registry, workspace map and `LIBRARIES.md`. Staged skills have:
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
2. Shows a file-by-file comparison using content hashes
3. Shows a conflict matrix (Q1-Q7: what to do with added/changed/removed files)
4. Creates a snapshot before applying (rollback via `--restore-snapshot`)
5. Bumps the version (SemVer: patch/minor/major)

When an upstream Library renames members, review the entire bundle update and its version changes. Router prose and references are not rewritten automatically; inspect them before re-syncing the bundle. A manual manifest rename alone is not an approved update or a repair for conflicting installed copies.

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
