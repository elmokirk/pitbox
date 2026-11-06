---
title: Uninstall Pitbox
description: Deactivate every Skill, remove the client entries and the workspace, then remove the CLI.
navigation:
  group: How-To
  order: 14
---

# Uninstall Pitbox

> Deactivation removes every Pitbox-managed install from your harnesses first; the rest is deleting folders.

## Step 1: Deactivate every Skill

List your governed Skills, then deactivate each one. Every deactivation previews first and removes only the reviewed entries:

```bash
pitbox status
pitbox deactivate <name>
```

In a terminal, review the plan and confirm when prompted. For scripts and agents, use the plan-bound pair instead:

```bash
pitbox deactivate <name> --require-plan --json
pitbox deactivate <name> --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

For a larger set, `deactivate-selected --skills a,b,c` batches them with one reviewed plan reference.

The batch preview reads and validates the workspace inventory once for the selection. Applying still checks each Skill and its installations afresh before removal; preview data is not reused for execution. If a source or destination changes, preview again. A failure after earlier removals keeps those completed results in the batch receipt; inspect it with `pitbox deactivate-selected --status RUN_ID --json` before deciding how to continue.

Deactivating a Skill marks it staged (in-progress) again; its source stays in the workspace and only its harness copies are removed. An automated test proves the claim: after deactivating every Skill in a clean workspace, no harness folder holds a Pitbox-managed Skill.

## Step 2: Verify the harnesses are clean

```bash
pitbox harness audit
```

Every Pitbox-managed Skill must be gone before continuing. The plan-bound command above refuses divergent or unverifiable same-name installs. Resolve those conflicts and preview again. Unrelated Skills stay. Legacy folders are reported and block global deactivation until you review and remove or move them yourself.

## Remove the native plugins

Before removing the CLI, follow the uninstall instructions for each installed native plugin:
[Claude Code](install-plugins.md#claude-code), [Codex](install-plugins.md#codex),
[Pi](install-plugins.md#pi), [OpenCode](install-plugins.md#opencode) and [Hermes](install-plugins.md#hermes)
(remove with `hermes plugins remove pitbox`). Restart each affected agent. Plugin removal does not remove separately synced Skills.

## Step 3: Remove the client entries

MCP entries written by `pitbox connect` and the Claude Code plugin live outside the workspace:

Pitbox has no `disconnect` command. Remove only the manual Pitbox MCP entry:

- Claude Code: use its MCP management UI or client removal command for the user-scope `pitbox` entry; for `connect --project`, remove `mcpServers.pitbox` from the project's `.mcp.json`.
- Codex: remove `[mcp_servers.pitbox]` and its `[mcp_servers.pitbox.env]` table from `~/.codex/config.toml`.
- OpenCode: remove `mcp.pitbox` from the project `opencode.json`, or from the existing global `~/.config/opencode/opencode.json` selected by `connect`.
- Hermes: follow the [Hermes undo instructions](connect-hermes.md#undo-and-troubleshooting).

Keep unrelated entries and restart the client. Native plugin removal is covered above.

Review timestamped config backups made by `connect` next to the client config. They can still contain the old entry; remove only backups you no longer need. Remove `PITBOX_ROOT` and any other Pitbox variables you added to your shell profile or user environment.

## Step 4: Remove the workspace

The workspace is a plain folder in Git. Push anything you want to keep, then delete the folder:

```bash
rm -rf ~/pitbox   # or your PITBOX_ROOT folder
```

PowerShell (review the resolved folder before removing it; adjust it if you chose another workspace):

```powershell
$workspace = Join-Path $env:USERPROFILE 'pitbox'
Get-Item -LiteralPath $workspace
Remove-Item -LiteralPath $workspace -Recurse
```

## Step 5: Remove the CLI

```bash
npm rm -g pitbox
```

Pitbox has no daemon or account to remove. npm may keep its download cache; deleting the package does not clear that cache or backups you made yourself.

## Upstream installer state

The pinned `skills@1.7.4` installer may leave `~/.agents/.skill-lock.json` and empty Skills folders. If `XDG_STATE_HOME` is set, its global lockfile lives at `$XDG_STATE_HOME/skills/.skill-lock.json` instead. The upstream remove command deletes an unused Skill entry by rewriting the lockfile; it does not delete the lockfile itself.

Pitbox deactivation does not edit this upstream lockfile: it removes only the plan's verified installation paths. Old installer metadata can therefore remain after all Pitbox copies are gone. Review individual obsolete entries if you need to clean them, retaining entries used by other tools. Do not delete ~/.agents wholesale; other agents and installers share it. Empty folders alone do not mean a Skill is installed.

## Related pages

- [Skill Lifecycle](../guide/skill-lifecycle.md) for what deactivation does to a Skill.
- [Connect Your Agents](./connect-agents.md) for the entries Step 3 removes.
- [New Machine Setup](./new-machine.md) if you are moving instead of leaving.
