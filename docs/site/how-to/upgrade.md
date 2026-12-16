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

## From 0.1.0 to 0.1.1: one way

The upgrade from 0.1.0 is one way. 0.1.1 reads the old name of the manifest field and writes `bundle` the first time it writes a manifest. After that write, Pitbox 0.1.0 reports the old field as missing and cannot use the workspace. The [changelog](../../../CHANGELOG.md) names the old field. So, before the first write:

1. Upgrade every Pitbox launcher on the machine: the CLI, each native plugin (below) and every manual MCP entry. An old plugin or MCP entry that still points at 0.1.0 breaks on the upgraded workspace.
2. Run `pitbox doctor`. It counts the manifests that still carry the old key (`manifest-keys`) and says when the registry was written by Pitbox 0.1.0.
3. Preview with `pitbox registry build`, then run its `Next:` line. Until the registry is refreshed, `pitbox registry check` reports that it uses the older format.
4. Bring the operator Skill up to date. A 0.1.0 workspace keeps the 0.1.0 operator Skill `pitbox` in the workspace and in every installed copy; it teaches options that 0.1.1 removed. `pitbox doctor` reports it as `operator-skill` and prints one command, `pitbox update pitbox --from "<package folder>/examples/skills/pitbox"`, quoted so it runs as printed in PowerShell and Git Bash. Run it to preview, then apply the printed `--yes --expect` command. The update backs up the old copy, refreshes the installed copies and prints the restore steps. If you changed the operator Skill yourself, review the preview's diff first.

The command that converts the registry prints a warning and names this page. In JSON, the warning type is `workspace-upgraded`. Later writes to the converted registry omit the warning.

There is no bulk rewrite of manifests; each one is upgraded when Pitbox next writes it, because a rewrite would change bytes that recorded findings approvals bind to.

What else changes for an existing workspace:

- History stays off. New workspaces commit after each write. Preview switching it on with `pitbox settings set preferences.history.auto_commit true --check`, then run the printed `Next:` line with its plan reference. If your workspace has files that are still outside Git history, commit the workspace once with Git. Pitbox then records each change. See [Workspace history](../guide/workspace-history.md).
- Pitbox keeps an installed edit you kept in 0.1.0 when the recorded upstream commit still matches the upstream head.
- Accepting High findings needs your interactive confirmation; an agent gets `owner-confirmation-required`. See the [trust model](../guide/trust-model.md).
- Settings: the rootless-ask key under `preferences.ingest` is gone, and the name-prefix key is now `preferences.ingest.prefix_with_bundle_name`. A stored old key is ignored; set the new key again if you changed it.
- A table layout saved by the 0.1.0 UI loses the Bundle column once; turn it back on in the column menu. A bookmark that grouped by the old column opens ungrouped.
- `--json` contracts changed; see the [changelog](../../../CHANGELOG.md).

## Refresh native plugins

Updating the CLI does not necessarily refresh the agent's cached plugin.
Use the same source you chose when installing:

- [Claude Code](install-plugins.md#claude-code): uninstall and reinstall the plugin
  using that section's commands, then restart Claude Code.
- [Codex](install-plugins.md#codex): remove and add the plugin again using that
  section's commands, restart Codex, and check hook trust in `/hooks`.
- [Pi](install-plugins.md#pi): remove and reinstall the package from the same
  local path or npm source, then restart Pi.
- [OpenCode](install-plugins.md#opencode): at the same package path, the 0.1.0
  wrapper keeps loading on OpenCode 1.x after a restart. OpenCode 2.x needs the
  new wrapper with a default export. Until you replace it, OpenCode 2.x does
  not load the 0.1.0 wrapper: its log shows `failed to load plugin ... must
  export a default definition`, and `pitbox_search`, `pitbox_skill_detail` and
  the session reminder are missing. `pitbox doctor` names this case as
  `opencode-plugin-wrapper`. Preview the upgrade with
  `pitbox connect opencode --plugin --json`, then run
  `pitbox connect opencode --plugin --yes` and restart OpenCode. Pitbox backs up
  the exact 0.1.0 wrapper before replacing it. If you customized the wrapper
  or moved the package, review the conflicting file and reconcile it manually
  before reconnecting.
- [Hermes](install-plugins.md#hermes): the plugin's MCP bootstrap resolves the
  installed CLI through `npm root -g`, so the upgrade is used on the next Hermes
  restart. If the plugin source changed, remove with `hermes plugins remove pitbox`,
  reinstall and enable it using that section's commands. For a manual MCP entry,
  update its script path as described in [Connect Hermes](connect-hermes.md#undo-and-troubleshooting).

### Troubleshooting: `opencode-plugin-wrapper`

`pitbox doctor` warns `OpenCode plugin wrapper from 0.1.0 (does not load on OpenCode 2.x)` when
`~/.config/opencode/plugins/pitbox.js` (or the one under `XDG_CONFIG_HOME`) is exactly the file that
`pitbox connect opencode --plugin` wrote in 0.1.0. Run `pitbox connect opencode --plugin --json` to see the
plan, then `pitbox connect opencode --plugin --yes`, and restart OpenCode. Pitbox keeps the old file as
`pitbox.js.bak-<time>`. A wrapper you edited is not reported; `connect` refuses to replace it, so compare it
with the preview by hand. This check is independent of `operator-skill`: run both steps, in either order.

For a manual MCP registration, compare its package script path with a fresh
`pitbox connect <client>` preview. If the package moved, remove only the old
Pitbox entry as described in [Uninstall](uninstall.md#step-3-remove-the-client-entries),
then reconnect after review.

Related: [Installation](../getting-started/installation.md),
[Check workspace health](check-health.md), [Troubleshooting](troubleshoot.md).
