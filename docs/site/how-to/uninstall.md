---
title: Uninstall Pitbox
description: Choose whether to keep installed Skills, clean reviewed copies if needed, then remove Pitbox and its client entries.
navigation:
  group: How-To
  order: 100
---

# Uninstall Pitbox

Choose whether to keep the ordinary Skill copies already installed in your agents or remove those copies too. Removing Pitbox itself does not require activating Skills in Inbox.

## Choose what to remove

- **Remove Pitbox but keep Skill copies:** skip Step 1. In Step 2, audit and record the copies you deliberately retain, then remove plugins, client entries, workspace and CLI. Retained Skills remain usable as ordinary files; Pitbox will no longer manage them. Keep any workspace source or private backup you still need before deleting it.
- **Also remove installed Skill copies:** follow Steps 1 and 2 before deleting Pitbox. Skills in Inbox and Retired Skills require a target-specific command. Active Skills also support global removal, as shown below. To remove only one Skill and keep Pitbox, follow [Remove a Skill](remove-a-skill.md).

## Step 1: Remove installed copies by lifecycle

List your governed Skills and inspect their installations:

```bash
pitbox status
pitbox harness audit
```

### Active Skills

For an Active Skill, `pitbox deactivate <name>` removes its verified copies across declared targets and marks it **Off** (`enabled: false`), keeping workspace source under `skills/active/`. In a terminal, review the plan and confirm when prompted.

```bash
pitbox status
pitbox deactivate <name>
```

For scripts and agents, use the plan-bound pair:

```bash
pitbox deactivate <name> --require-plan --json
pitbox deactivate <name> --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

For a larger set of **Active** Skills, `deactivate-selected --skills a,b,c` batches global deactivation with one reviewed plan reference. Use target-specific removal for Skills in Inbox and Retired Skills.

The batch preview reads and validates the workspace inventory once for the selection. Applying still checks each Skill and its installations afresh before removal; preview data is not reused for execution. If a source or destination changes, preview again. A failure after earlier removals keeps those completed results in the batch receipt; inspect it with `pitbox deactivate-selected --status RUN_ID --json` before deciding how to continue.

### Inbox and Retired Skills

Adoption can leave a Skill in Inbox with an existing installed copy. A retired (`deprecated`) Skill can also retain copies. Global `deactivate <name>` refuses these states with `Use --harness to remove installed copies without changing lifecycle`. Do not activate a Skill just to remove it.

Remove each audited target with `pitbox deactivate <name> --harness <target>`. For General agents, use this reviewed pair:

<!-- e2e:staged-uninstall -->
```bash
pitbox deactivate <name> --harness agents --require-plan --json
pitbox deactivate <name> --harness agents --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

Repeat with `--harness claude-code` or another audited separate target as needed. General agents is shared by Codex, Grok Build, OpenCode and Pi; remove it as a group with `agents`. Target-scoped removal leaves lifecycle unchanged. In the app, **Manage in agents** can untick verified installed copies of Skills in Inbox or Retired Skills and review their removal. See [Install targets](install-targets.md).

Automated tests cover both globally deactivating Active Skills and removing copies of adopted, never-activated Skills, including retired ones.

## Step 2: Verify the copies were removed

```bash
pitbox harness audit
```

If you chose to remove copies too, every intended Pitbox-managed installation must be gone before continuing. If you chose to keep copies, review and record the deliberately retained installations instead. The plan-bound commands above refuse divergent or unverifiable same-name installs. Resolve those conflicts and preview again. Unrelated Skills stay. Legacy folders are reported and block global deactivation until you review and remove or move them yourself.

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
npm rm --global @pitbox/cli
```

Pitbox has no daemon or account to remove. npm may keep its download cache; deleting the package does not clear that cache or backups you made yourself.

## Upstream installer state

The pinned `skills@1.11.0` installer may leave `~/.agents/.skill-lock.json` and empty Skills folders. If `XDG_STATE_HOME` is set, its global lockfile lives at `$XDG_STATE_HOME/skills/.skill-lock.json` instead. The upstream remove command deletes an unused Skill entry by rewriting the lockfile; it does not delete the lockfile itself.

Pitbox deactivation does not edit this upstream lockfile directly. It calls the original installer for installer-owned copies after backing them up. The installer retains entries that still serve another target. Old installer metadata can therefore remain after all Pitbox copies are gone. Review individual obsolete entries if you need to clean them, retaining entries used by other tools. Do not delete ~/.agents wholesale; other agents and installers share it. Empty folders alone do not mean a Skill is installed.

## Related pages

- [Skill Lifecycle](../guide/skill-lifecycle.md) for what deactivation does to a Skill.
- [Connect Your Agents](./connect-agents.md) for the entries Step 3 removes.
- [New Machine Setup](./new-machine.md) if you are moving instead of leaving.
