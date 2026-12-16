---
title: New Machine Setup
description: Clone your workspace repository, install the CLI, and resync every Skill into the local agents.
navigation:
  group: How-To
  order: 70
---

# New Machine Setup

Set up another machine by installing Pitbox, cloning your workspace and reviewing a fresh sync.

## Step 1: Install the prerequisites

You need Node.js 22.20+, npm and Git. Install the Pitbox CLI from npm:

```bash
npm i -g @pitbox/cli
```

## Step 2: Clone your workspace

Clone the Git repository that holds your workspace:

```bash
git clone <your-workspace-remote> ~/pitbox
```

Automatic history starts off in the clone because the machine-local settings do not travel with Git. To enable it, follow [Workspace history](../guide/workspace-history.md).

The default `~/pitbox` is found from anywhere after cloning. If you clone somewhere else, run `pitbox init <folder>` once: it changes no Skills and makes the clone the default workspace. Alternatively, point `PITBOX_ROOT` at the folder in your shell profile:

```bash
export PITBOX_ROOT=/path/to/your/workspace
```

The workspace marker (`product: pitbox` in `registry/skills.yaml`) is what makes the folder count; `PITBOX_ROOT` just tells Pitbox where it lives.

PowerShell (current session; add the same assignment to your PowerShell profile to persist it):

```powershell
$env:PITBOX_ROOT = 'C:/path/to/your/workspace'
```

## Step 3: Check the workspace

```bash
pitbox doctor
pitbox status
```

`doctor` validates the workspace and checks Node, Git and the installer pin offline. `status` lists your governed Skills with their versions.

Only committed files travel with the clone. Before you leave the old machine, run `git -C ~/pitbox status --ignored --short skills/`. Lines marked `??` or `M` are not committed yet: run `pitbox validate`, then commit and push them. Lines marked `!!` are files Git ignores: copy each such Skill file to the same path in the new clone, then run `pitbox validate` and `pitbox scan --all` before you sync.

### Recreate machine-local state

These gitignored files do not travel with git clone:

- `registry/pitbox.settings.json`: missing settings use built-in defaults. Review `pitbox settings show`, then recreate supported preferences with `pitbox settings set <key> <value> --check` and run the printed apply command.
- `registry/packs.yaml`: Pack definitions are git-ignored by default, so cloning alone does not restore your selections. Restore a deliberate private backup as described below, or recreate each selection with `pitbox pack create <name> --members <skill,other-skill> --json`, then repeat with `--expect PLAN_REF --yes --json` after review. An exported Pack repository does not restore this local selection.
- Scan receipts in `registry/scan-state.json`: run `pitbox scan --all` to recreate hashes from this machine's Skill bytes and review findings before sync. Old scan receipts are not needed.
- Pending agent requests and decision history in `registry/_requests/` do not travel. Review `pitbox requests list` on the old machine before moving; resolve pending requests there or ask agents to file any still-needed requests again on the new machine.

### Back up and restore private Pack definitions

Before leaving the old machine, deliberately copy **only** `registry/packs.yaml` into a private backup outside the workspace, or store that definition file in an owner-controlled private repository. This preserves Pack names, descriptions and member selections. Review the file before transfer; Pack names and membership can be private. Never force-add all ignored files or include this file in a public product/Pack export.

After cloning on the new machine, inspect any existing `registry/packs.yaml` before replacing it. Restore the reviewed file to `registry/packs.yaml`, then run `pitbox pack list --json` and `pitbox pack show <name> --json` for each Pack. Check members against the cloned Skills; repair missing members through a reviewed Pack update. Restoring definitions neither installs nor activates Skills.

Settings, scan receipts, requests, operation logs and installation observations stay machine-local; do not include them in that transfer. Recreate those needed on the new machine. See [Create and publish a Pack](publish-a-pack.md#keep-a-private-backup-of-the-selection).

Installation audit and installation status are local observations too. Rebuild them on this machine; cloning source does not install Skills. See [Settings](../reference/settings.md), [Local workflows](../reference/local-workflows.md) and [Security scan](../guide/security-scan.md).

## Step 4: Resync your Skills

The agent folders on the new machine are empty (or hold whatever this machine already had). Reinstall every active Skill into its declared targets:

```bash
pitbox sync-all        # preview the full batch plan first
pitbox sync-all --yes  # after you reviewed the plan
```

To continue an interrupted batch, use its saved run ID: `pitbox sync-all --status <run_id>` to inspect it, then `pitbox sync-all --resume <run_id> --yes` after review. A changed source or plan needs a fresh preview. See [Sync Skills](./sync-skills.md).

## Step 5: Reconnect your agent clients

Client configs (MCP entries, the Claude Code plugin) are per machine. Run through [Connect Your Agents](./connect-agents.md) again.

## Related pages

- [Installation](../getting-started/installation.md) for the requirements and diagnostics.
- [Sync Skills](./sync-skills.md) for batch behavior and drift checks.
- [Uninstall](./uninstall.md) for the reverse direction.
