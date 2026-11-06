---
title: Quickstart
description: Add and install a Skill in one run, or review staging, activation and sync separately.
navigation:
  group: Getting Started
  order: 2
---

# Quickstart

The first sync needs network to fetch the pinned `skills@1.7.4` installer through npx once; local workspace operations work offline, but npm may contact its registry on later syncs, and remote imports, source updates and explicit update checks still need network.

Start with [Installation](./installation.md) and a workspace from `pitbox init`. For the fastest first success, sync the bundled active `pitbox` Skill as shown in the [README](../../../README.md). This walkthrough follows the README's external-repository example.

If you already have Skills installed in your agents, start with [adoption](./create-a-workspace.md#bring-installed-skills-into-the-workspace): review one to three of your own Skills, then bring in the rest with `adopt --all`. Existing installations stay untouched; activation and sync are separate choices.

## Add and install in one run

Use a source you trust. In your workspace, run:

```bash
cd ~/pitbox
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable
```

Review the staging plan and scan findings. After staging, accept **Activate and install now?** (default yes), then choose harness folders with Space and Enter. Pitbox shows the activation and sync plans and uses the existing installer. The final success line names the workspace root and the exact harness folders written. The source URL and commit stay recorded in the central registry; the Skill stays private.

Declining the follow-up leaves the Skill under `skills/in-progress/` and prints the activate and sync commands for later. `--json`, non-terminal calls and `--yes` without `--install` keep staging only. Other supported sources include `owner/repo`, skills.sh URLs, folders, ZIPs and `.skill` files. Use `pitbox adopt` for existing installations.

### Choose explicit targets with one reviewed plan

```bash
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --install claude-code,agents --strict
```

Use this instead of the interactive example for a fresh Skill. Review one plan covering stage, activate and sync. `--install default` selects the enabled workspace targets. A value is required; `--install` alone fails. `--strict` blocks high scan findings; validation and scanning do not prove a Skill is safe or useful.

For scripts, save and inspect the preview before applying it. These commands work in Git Bash, bash and zsh:

```bash
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --install claude-code,agents --strict --json > add-plan.json
cat add-plan.json
```

After reviewing the plan, apply the same source and options with its plan reference:

```bash
plan_ref=$(node -p "JSON.parse(require('node:fs').readFileSync('add-plan.json','utf8')).data.plan_ref")
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --install claude-code,agents --strict --yes --expect "$plan_ref"
```

A changed source, registry or destination plan is refused; request a fresh preview. Claude Code uses its own folder. General agents (`agents`) writes the shared `~/.agents/skills` folder; see [Install targets](../how-to/install-targets.md) for visibility and harness-specific folders.

## Optional: review each stage separately

This is an alternative to the add examples above, using the same Skill name. If you completed an add-and-install example here or in the README, skip this section: the Skill is already imported, active and installed. Use the steps below for a fresh Skill when you want to review the staged content before activation. If you staged it but declined installation, continue at step 2.

### 1. Stage one Skill

Use a source you trust. This selects one folder so the upstream repository's copies for other agents do not collide:

```bash
cd ~/pitbox
pitbox ingest-from "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --yes
```

Pitbox scans and stages the Skill under `skills/in-progress/`, recording its source URL and commit. Review the plan and findings before confirming in a terminal; `--yes` confirms without a prompt. Other accepted inputs include `owner/repo`, a pasted `npx skills add owner/repo` command, a skills.sh URL, a folder, a ZIP or a `.skill` file. Use `pitbox adopt` for existing harness installations.

### 2. Validate and review

```bash
pitbox validate
```

Read the staged Skill and its scan findings. Validation checks structure; it does not prove the Skill is safe or useful. After a reviewed hand edit, run `pitbox scan pbakaus-impeccable` before syncing.

### 3. Activate: preview, then confirm

```bash
pitbox activate pbakaus-impeccable
pitbox activate pbakaus-impeccable --expect PLAN_REF --yes # replace PLAN_REF with the value printed above
```

Replace `PLAN_REF` with the `plan_ref` printed by the preview. A changed plan is refused. Activation makes the Skill installable; it does not install it.

### 4. Sync: preview, then confirm

```bash
pitbox sync pbakaus-impeccable --target claude-code
pitbox sync pbakaus-impeccable --target claude-code --yes
```

Review the target before confirming. In a terminal, the first call asks for confirmation; decline it to use the separate confirm call. Non-interactive text mode prints the plan and refuses the write without `--yes`.

The boxed SKILLS banner comes from the pinned upstream installer invoked by sync, not from Pitbox.

v0.1 installs copies. Claude Code has its own folder; Codex, Cursor, GitHub Copilot, OpenCode and Pi share `~/.agents/skills` and switch on and off together. Pi reads General agents (`~/.agents/skills`) natively; its own folder is optional and only for Pi-only Skills; see [Shared folder or the agent's own folder](../how-to/install-targets.md#shared-folder-or-the-agents-own-folder).

### 5. Check the result

```bash
pitbox status
pitbox harness audit
git add -A
git commit -m "Add pbakaus-impeccable"
```

Status shows the governed Skill; audit compares installed content with the workspace. Git needs the identity described in [Installation](./installation.md).

## Later: metadata and projections

After manually changing `skill.yaml`, use `pitbox metadata-sync <skill>` to mirror metadata into `SKILL.md`. Use `pitbox registry build --with-libraries` when generated registry or library projections need refreshing. Preview each command before confirming with `--yes`. Neither command activates a staged Skill, and neither is needed in the walkthrough above.

## Next steps

- [Core concepts](../guide/core-concepts.md) for the registry and lifecycle model.
- [Commands](../reference/commands.md) for CLI flags.
- [Sync Skills](../how-to/sync-skills.md) for other targets and batches.
- [Connect agents](../how-to/connect-agents.md) for local MCP access.
