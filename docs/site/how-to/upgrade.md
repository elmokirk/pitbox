---
title: Upgrade Pitbox
description: Upgrade the CLI and native plugins while keeping your workspace and installed Skills.
navigation:
  group: How-To
  order: 80
---

# Upgrade Pitbox

Upgrade the global CLI:

```bash
npm install -g @pitbox/cli@latest
pitbox doctor
```

This replaces the installed package. Your workspace (by default `~/pitbox`) and
installed Skills stay untouched. Review any doctor findings before continuing.
If the local UI is running, stop it with Ctrl+C and restart `pitbox ui` from
your workspace so it uses the new build.

## Refresh native plugins

Updating the CLI does not necessarily refresh the agent's cached plugin.
Use the same source you chose when installing:

- [Claude Code](install-plugins.md#claude-code): uninstall and reinstall the plugin
  using that section's commands, then restart Claude Code.
- [Codex](install-plugins.md#codex): remove and add the plugin again using that
  section's commands, restart Codex, and check hook trust in `/hooks`.
- [Pi](install-plugins.md#pi): remove and reinstall the package from the same
  local path or npm source, then restart Pi.
- [OpenCode](install-plugins.md#opencode): when the package path changes, inspect
  and remove only the generated `pitbox.js`, preview reconnecting, then confirm
  using that section's commands and restart OpenCode. At an unchanged path,
  restart OpenCode to reload the updated module.
- [Hermes](install-plugins.md#hermes): the plugin's MCP bootstrap resolves the
  installed CLI through `npm root -g`, so the upgrade is used on the next Hermes
  restart. If the plugin source changed, remove with `hermes plugins remove pitbox`,
  reinstall and enable it using that section's commands. For a manual MCP entry,
  update its script path as described in [Connect Hermes](connect-hermes.md#undo-and-troubleshooting).

For a manual MCP registration, compare its package script path with a fresh
`pitbox connect <client>` preview. If the package moved, remove only the old
Pitbox entry as described in [Uninstall](uninstall.md#step-3-remove-the-client-entries),
then reconnect after review.

Related: [Installation](../getting-started/installation.md),
[Check workspace health](check-health.md), [Troubleshooting](troubleshoot.md).
