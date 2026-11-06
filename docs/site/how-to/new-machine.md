---
title: New Machine Setup
description: Clone your workspace repository, install the CLI, and resync every Skill into the local harnesses.
navigation:
  group: How-To
  order: 7
---

# New Machine Setup

> Your workspace is a Git repository, so a new laptop is ready in minutes: clone, install, resync.

## Step 1: Install the prerequisites

Node.js 22.20+ and Git. Before npm publication, [verify and install the reviewed local archive](../getting-started/installation.md#install-a-reviewed-local-archive-before-npm-publication). After publication, install the Pitbox CLI from npm:

```bash
npm i -g pitbox
```

## Step 2: Clone your workspace

Clone the Git repository that holds your workspace:

```bash
git clone <your-workspace-remote> ~/pitbox
```

The default `~/pitbox` is found from anywhere after cloning. If you clone somewhere else, point `PITBOX_ROOT` at the folder in your shell profile:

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

### Recreate machine-local state

These gitignored files do not travel with git clone:

- `registry/pitbox.settings.json`: missing settings use built-in defaults. Review `pitbox settings show`, then recreate supported preferences with `pitbox settings set <key> <value> --json` and repeat with `--yes --json` after reviewing the plan.
- `registry/packs.yaml`: missing Pack definitions start as an empty list. Recreate each desired selection with `pitbox pack create <name> --members <skill,other-skill> --json`, then repeat with `--expect PLAN_REF --yes --json` after review. An exported Pack repository does not restore this local selection.
- Scan receipts in `registry/scan-state.json`: run `pitbox scan --all` to recreate hashes from this machine's Skill bytes and review findings before sync. Old scan receipts are not needed.

Harness audit and installation status are local observations too. Rebuild them on this machine; cloning source does not install Skills. See [Settings](../reference/settings.md), [Local workflows](../reference/local-workflows.md) and [Security scan](../guide/security-scan.md).

## Step 4: Resync your Skills

The harness folders on the new machine are empty (or hold whatever this machine already had). Reinstall every active Skill into its declared targets:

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
