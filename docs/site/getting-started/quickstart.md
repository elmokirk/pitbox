---
title: Quickstart
description: Add and install a Skill or a whole Source in one run, or review import, activation and install separately.
navigation:
  group: Getting Started
  order: 40
---

# Quickstart

The external import and first sync below need network access. See [Installation](installation.md) for the pinned installer and offline limits.

Start with [Installation](./installation.md) and a workspace from `pitbox init`. For the fastest first success, sync the bundled active `pitbox` Skill as shown in the [README](../../../README.md). This guide covers the next step, adding your own Skills.

If you already have Skills installed in your agents, start with [adoption](./create-a-workspace.md#bring-installed-skills-into-the-workspace): review one to three of your own Skills, then bring in the rest with `adopt --all`. Existing installations stay untouched; activation and sync are separate choices.

For a Skill you just created in your agent, preview `pitbox adopt <name> --activate` to register it as active in one step. See [Keep your Skill habits](../guide/keep-your-skill-habits.md) for the reviewed apply and how to bring native edits back into Pitbox.

## Add and install in one run

Use a source you trust. In your workspace, run:

```bash
cd ~/pitbox
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable
```

Review the import plan and scan findings. After importing, accept **Activate and install now?** (default yes), then choose agent folders with Space and Enter. Pitbox shows the activation and sync plans and uses the existing installer. The final success line names the workspace root and the exact agent folders written. The source URL and commit stay recorded in the central registry; the Skill stays private.

Declining the follow-up leaves the Skill under `skills/inbox/` and prints the activate and sync commands for later. `--json`, non-terminal calls and `--yes` without `--install` leave the Skill in Inbox. Other supported sources include `owner/repo`, skills.sh URLs, folders, ZIPs and `.skill` files. Use `pitbox adopt` for existing installations.

### Choose explicit targets with one reviewed plan

```bash
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --install claude-code,agents --strict
```

Use this instead of the interactive example for a fresh Skill. Review one plan covering import, activation and sync. `--install default` selects the enabled workspace targets. A value is required; `--install` alone fails. Activation and installation block unaccepted High findings. Validation and scanning do not prove a Skill is safe or useful.

For scripts, save and inspect the preview before applying it. These commands work in Git Bash, bash and zsh:

```bash
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --install claude-code,agents --strict --json > add-plan.json
cat add-plan.json
```

A plan reference identifies the exact preview you reviewed. After reviewing the plan, apply the same source and options with its plan reference:

```bash
plan_ref=$(node -p "JSON.parse(require('node:fs').readFileSync('add-plan.json','utf8')).data.plan_ref")
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --install claude-code,agents --strict --yes --expect "$plan_ref"
```

A changed source, registry or destination plan is refused; request a fresh preview. Claude Code uses its own folder. General agents (`agents`) writes the shared `~/.agents/skills` folder; see [Install targets](../how-to/install-targets.md) for visibility and agent-specific folders.

### Add a whole Source

A GitHub repository with many Skills is one Source. Pitbox stages every Skill individually, all with the same Source, and never asks whether to bundle them:

```bash
pitbox add owner/skills --install claude-code --brief
```

Review the plan, then apply it with `--yes --expect PLAN_REF` (replace `PLAN_REF` with the value from the preview). If a Skill has High findings, the preview marks it as skipped and the others stay in the plan. Read the findings, decide, and only then preview again with `--accept-findings`. In the app, **Add a source** opens the Inbox; choose **Review N Skills**, keep the Sources you want selected, choose **Activate N Skills**, then **Install in agents**. See [Install a Skill library](../how-to/install-a-skill-library.md).

## Optional: review each stage separately

This section is an alternative way to import `pbakaus-impeccable`. Skip it only if you already imported and installed that Skill using an example above. The README walkthrough installs the bundled `pitbox` Skill and does not replace these steps. Use the steps below for a fresh Skill when you want to review the imported content before activation. If you imported it but declined installation, continue at step 2.

### 1. Import one Skill

Use a source you trust. This selects one folder so the upstream repository's copies for other agents do not collide:

```bash
cd ~/pitbox
pitbox ingest-from "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable
```

Pitbox scans the Skill and copies it into `skills/inbox/`, recording its source URL and commit. Review the plan and findings before confirming in a terminal. Other accepted inputs include `owner/repo`, a pasted `npx skills add owner/repo` command, a skills.sh URL, a folder, a ZIP or a `.skill` file. Use `pitbox adopt` for existing agent installations.

### 2. Validate and review

```bash
pitbox validate
```

Read the Skill in Inbox and its scan findings. Validation checks structure; it does not prove the Skill is safe or useful. After a reviewed hand edit, run `pitbox scan pbakaus-impeccable` before syncing.

### 3. Activate: preview, then confirm

```bash
pitbox activate pbakaus-impeccable
pitbox activate pbakaus-impeccable --expect PLAN_REF --yes # replace PLAN_REF with the value printed above
```

Replace `PLAN_REF` with the `plan_ref` printed by the preview. A changed plan is refused. Activation makes the Skill installable; it does not install it.

### 4. Install: preview, then confirm

```bash
pitbox sync pbakaus-impeccable --target claude-code
pitbox sync pbakaus-impeccable --target claude-code --yes
```

Review the target before confirming. In a terminal, the first call asks for confirmation; decline it to use the separate confirm call. Non-interactive text mode prints the plan and refuses the write without `--yes`.

The boxed SKILLS banner comes from the pinned upstream installer invoked by sync, not from Pitbox.

v0.1 installs copies. Claude Code has its own folder; Codex, Grok Build, OpenCode and Pi share `~/.agents/skills` and switch on and off together. Pi reads General agents (`~/.agents/skills`) natively; its own folder is optional and only for Pi-only Skills; see [Shared folder or the agent's own folder](../how-to/install-targets.md#shared-folder-or-the-agents-own-folder).

### 5. Check the result

```bash
pitbox status
pitbox harness audit
git add -A
git commit -m "Add pbakaus-impeccable"
```

Status shows the governed Skill; audit compares installed content with the workspace. Git needs the identity described in [Installation](./installation.md).

## Later: metadata and projections

After manually changing `skill.yaml`, use `pitbox metadata-sync <skill>` to mirror metadata into `SKILL.md`. Use `pitbox registry build --with-libraries` when generated registry or library projections need refreshing. Preview each command before confirming with `--yes`. Neither command activates a Skill in Inbox, and neither is needed in the walkthrough above.

## Next steps

- [Core concepts](../guide/core-concepts.md) for the registry and lifecycle model.
- [Commands](../reference/commands.md) for CLI flags.
- [Sync Skills](../how-to/sync-skills.md) for other targets and batches.
- [Project Skills](../how-to/project-skills.md) to install a Skill in one project only.
- [Connect agents](../how-to/connect-agents.md) for local MCP access.
