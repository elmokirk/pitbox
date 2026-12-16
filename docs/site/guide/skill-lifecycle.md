---
title: Skill Lifecycle
description: "Import, review, activate, install, update, turn off and remove a Skill."
navigation:
  group: Guide
  order: 20
---

# Skill Lifecycle

> From source to production: how a skill moves through Pitbox.

## The full journey

```mermaid
flowchart LR
  S[Source: GitHub, local folder or archive] --> I[Review import and scan]
  I --> C[Skill in Inbox]
  C --> R[Review activation]
  R --> A[Active source]
  A --> P[Review install]
  P --> H[Agent copies]
  A --> O[Review global deactivation]
  O --> F[Off source]
  F --> R
  A --> X[Remove workspace Skill and managed global copies]
```

## What the statuses mean

| Status in the UI | CLI value | Meaning | What you can do |
|---|---|---|---|
| **Active** (green) | `active` | Reviewed and ready. | Install it in agents, turn it off, add it to a Pack. |
| **Inbox** (blue) | `inbox` | In your workspace, waiting for your review. Activate before installing anywhere new; previously installed copies (for example through `adopt`) stay as they are. New imports land here. | Read it and its scan findings, then **Review activation**, or activate and install together through **Manage in agents**. |
| **Retired** (red) | `deprecated` | Manually marked deprecated. Pitbox keeps the files and blocks new installs; existing copies may remain. | Inspect and remove any remaining copies under Installations. |

**Turn off** keeps `lifecycle: active` and sets `enabled: false` after verified agent copies are removed. The **Off** badge appears on the lifecycle entry in **Action results** and in the Skill reader. Use `pitbox activate your-skill --json` to preview turning it on again, then repeat with `--yes --expect PLAN_REF --json`. Review a separate sync plan to install it.

## Off and Retired

`pitbox deactivate <skill>` uninstalls reviewed agent copies and marks the Skill **Off**. Its source stays under `skills/active/`. Review activation before syncing it again. General agents is a shared folder: installing or removing there affects Codex, Grok Build, OpenCode and Pi together. Pitbox counts Pi as a reader of General agents.

Retired is a separate manual lifecycle state that blocks new installs; it does not prove installed copies were removed.

Use [`pitbox project remove`](../how-to/project-skills.md#remove-a-skill-from-this-project) to remove a project copy.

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

Retirement does not remove existing agent copies. Inspect them with `pitbox harness audit` and remove each verified target through `pitbox deactivate your-skill --harness <target>` or **Manage in agents**; global deactivation accepts only Active Skills. See [Uninstall](../how-to/uninstall.md#inbox-and-retired-skills) for the plan-bound pair, or [Remove a Skill](../how-to/remove-a-skill.md) (`pitbox remove`) to delete the Skill from the workspace too.

In **Manage in agents**, eligible empty cells for Skills in Inbox can be checked. The combined review activates those Skills before installing them. Existing verified copies can be unticked and removed without changing lifecycle, including copies of Skills in Inbox or Retired. Linked folders must be managed through their canonical target; undeclared targets and changed, broken or invalid copies are disabled. Global **Turn off** still requires an Active Skill. See [Choose install folders](../how-to/install-targets.md) for target-specific removal.

## Stage 1: Ingest

```bash
pitbox ingest-from "npx skills add <owner>/<repo>"
```

- Accepts: `npx` command, GitHub URL, `owner/repo`, local path, ZIP, `.skill`
- One import path: every Skill of a Source lands in Inbox individually with the same `source_id`, in a terminal, with `--json`, from an agent and from the app. Pitbox never asks "bundle or flat" and never writes a generated `SKILL.md`; a real Bundle (a root `SKILL.md` with nested Skills) stays one unit
- Import skips collisions with a warning; use `--strict` to abort instead.
- Provenance is set automatically: `layer: external`, `origin: github|zip|directory`, `origin_url`, `origin_ref` (commit SHA) and the Source key `provenance_meta.source_id` ([Source key](../reference/source-provenance.md#source-key))

## Update metadata

```bash
pitbox metadata-sync --all --yes
pitbox registry build
```

Mirrors manifest metadata into SKILL.md. `registry build` also regenerates the registry and the workspace map. Skills in Inbox have:
- `skill.yaml` with full governance metadata
- Provenance: `layer`, `origin`, `origin_url`, `version`
- Lifecycle: `inbox`

## Activate a Source or selection

In **Inbox**, choose **Review N Skills**. Skills are grouped by Source and all start selected. Use **Search skills** or **Filters** to narrow the list; each Source count follows the filters. **Clear filters** in Inbox review preserves your Skills filters. Clear a Source's checkbox to skip it, or expand it to change single Skills, then choose **Activate N Skills**. **Clear** in Inbox review clears the visible Inbox selection and preserves selections on the Skills page. High findings open **Review the risks** in the same review. Confirm the count in the review. If activation removes a Source, closing the receipt moves keyboard focus to the next remaining Source, or the previous one if it was last. See [Review new Skills in the Inbox](../how-to/use-the-local-ui.md#review-new-skills-in-the-inbox). When all Inbox Skills have been activated, choose **Back to Inbox**.

From the CLI, review named Skills, every Inbox Skill of one Source, or eligible Skills across the whole Inbox. Large selections share one receipt. A Skill blocked by High findings appears individually in the receipt while eligible Skills proceed. To accept the findings of named Skills after reading them, preview `pitbox activate <name> --accept-findings`; `--source` and `--clean-inbox` never accept findings.

```sh
pitbox activate your-skill your-helper --json
pitbox activate --clean-inbox --json
pitbox activate --clean-inbox --yes --expect PLAN_REF --json
pitbox activate --source owner/repo --json
pitbox activate --source owner/repo --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
```

Replace PLAN_REF with the reference from the matching preview. The apply result includes one receipt item per Skill and exits with code 1 if any item fails or was not run, or if every Skill was blocked by High findings. The local UI keeps the progress dialog open while it checks the saved receipt for longer batches. If activation stops, it shows completed Skills, failures and Skills that were not run. From the CLI, read a saved result with `pitbox activate --status RUN_ID --json`, using the `run_id` from the batch result. Follow the [recovery steps](../how-to/troubleshoot.md) before confirming a fresh selection. To install activated Skills, [review a separate sync plan](../how-to/sync-skills.md). For a whole Source use `pitbox sync-all --source owner/repo --target <ids>`, or import, activate and install in one reviewed plan with `pitbox add <source> --install <targets>` ([Install a whole Source](../how-to/install-a-whole-source.md)). In the app, the Inbox review offers **Install** for exactly the Skills it activated.

## Stage 3: Review, activate, and install

Review the source, provenance and version of the Skill in Inbox before activating it. `metadata-sync` and `registry build` do not promote it. Once the Skill is Active and enabled, install it explicitly (the CLI command is `sync`):

```bash
pitbox sync <skill> --target <harness> --yes
pitbox sync-all --yes
```

The skill is copied into its verified global destination. Claude Code has its own folder; Codex, Grok Build, OpenCode and Pi share ~/.agents/skills, so Pitbox switches them on and off together. Pitbox counts Pi as a reader of General agents (`~/.agents/skills`; source and date in [Supported agents](../reference/harnesses.md)); its own folder is optional and only for Pi-only Skills; see [Shared folder or the agent's own folder](../how-to/install-targets.md#shared-folder-or-the-agents-own-folder).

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

When an upstream Bundle renames its nested Skills, review the entire Bundle update and its version changes. The root `SKILL.md` and its references are not rewritten automatically; inspect them before re-syncing the bundle. A manual manifest rename alone is not an approved update or a repair for conflicting installed copies.

## Stage 5: Deactivate

```bash
pitbox deactivate your-skill --require-plan --json
pitbox deactivate your-skill --require-plan --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
```

The global operation removes verifiable installed copies first. Successful removal sets `enabled: false` and keeps the Skill in the Registry and under `skills/active/`. A failed removal leaves the setting unchanged for inspection. Existing `_disabled-` directories, invalid or legacy-only copies, and same-name installations outside declared targets block deactivation rather than being deleted blindly.

For a **single, separate** agent, `pitbox deactivate <skill> --harness claude-code --json` previews a temporary unsync. After `--yes`, lifecycle stays `active`; a later `sync-all` may reinstall that copy. Codex, Grok Build, OpenCode and Pi share the universal directory. Use `pitbox deactivate <skill> --harness agents` to preview removal for that whole group; a single-member removal is refused with `shared-destination`. Pitbox counts Pi as a reader of General agents (`~/.agents/skills`; source and date in [Supported agents](../reference/harnesses.md)); its own folder is optional and only for Pi-only Skills; see [Shared folder or the agent's own folder](../how-to/install-targets.md#shared-folder-or-the-agents-own-folder).

## Stage 6: Audit

```bash
pitbox harness audit --json
```

Detects `behind`, `ahead`, `content`, `broken`, and `renamed-away` states for installed copies. The audit also checks the structure of each Bundle (root `SKILL.md` and nested `skills/` folder). It does not install skills into remote MCP clients.

## Related pages

- [Core concepts](./core-concepts.md) for the registry model.
- [Commands](../reference/commands.md) for CLI flags.
- [Troubleshooting](../how-to/troubleshoot.md) for known issues.
