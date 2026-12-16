---
title: Install Native Agent Plugins
description: Install Pitbox in Claude Code, Codex, Hermes, Pi or OpenCode and connect the registry discovery tools.
navigation:
  group: How-To
  order: 110
---

# Install Native Agent Plugins

Install the Pitbox CLI and [create a workspace](../getting-started/create-a-workspace.md) first.
Workspace discovery uses `PITBOX_ROOT`, otherwise walks up from the agent's working
folder, then uses [the default workspace](../guide/workspaces.md#how-pitbox-finds-a-workspace) from `pitbox init`, then checks `~/pitbox`. An invalid explicit override never falls back.
Use one Pitbox MCP registration per agent. Pitbox can supply a list of up to eight active Skills
that pass the scan gate and are absent from the agent's global Skill folders. Project copies
are outside this check. Each entry has a name and up to 80 description characters, within a
1,000-character list. Ask the agent to search for Skills beyond the list.
See [which hosts use the MCP instructions and which use the plugin](../guide/how-pitbox-works-with-agents.md#control-pitbox-per-project).
Put `pitbox` on PATH if your hook uses the CLI fallback, including when you set `PITBOX_PACKAGE` to locate the hook runtime.

For local testing, replace `/absolute/path/to/pitbox-package` below with a reviewed
Pitbox checkout or installed package folder. Keep that folder in place while a
local package or OpenCode plugin refers to it. No server needs to be started by hand.

## Route Skill installation requests through Pitbox

The reminders are advisory: no command interception or blocking hook is added. For a GitHub URL, a skills.sh link or a pasted `npx skills add` command, the agent extracts the source and previews `pitbox add <source>` instead of running `npx skills add` or copying folders. The CLI works without MCP. Non-interactive Pitbox CLI calls use `--json`. The agent shows the plan and waits for confirmation before `--yes --expect PLAN_REF`; it asks which agents before adding `--install <targets>`. If `pitbox` is not on PATH, it tells you and asks before falling back.

```bash
pitbox add https://github.com/example/skills --json
# Only after choosing agents: preview a combined import and install.
pitbox add https://github.com/example/skills --install agents --json
# Only after confirmation:
# replace PLAN_REF with the value printed above
pitbox add https://github.com/example/skills --install agents --yes --expect PLAN_REF --json
```

Hermes can load the registry Skill for general discovery guidance on demand. See [agent setup](./agent-setup.md), [add command](../reference/commands.md) and [connection guide](connect-agents.md).

## Claude Code

In Claude Code, register the repository marketplace and install:

```text
/plugin marketplace add /absolute/path/to/pitbox-package
/plugin install pitbox@pitbox
```

After publication, the marketplace source can also be `elmokirk/pitbox`.
The plugin adds the `pitbox` operator Skill and a local MCP server that sends the
Skill list in its instructions. Its fallback `SessionStart` hook
loads the Pitbox settings code from `PITBOX_PACKAGE` when set. Otherwise it
first checks for the runtime alongside the plugin package. If it finds no
runtime there and a local npm CLI is available, the script runs `npm root -g`
through Node to locate the global installation. This lookup uses no network
and installs nothing.
The script checks the effective settings using the trusted `PITBOX_PROJECT` binding
or the session directory supplied by the host. It prints the list when both
integration and reminders are enabled and the plugin's MCP entry is absent. An unavailable runtime or invalid
settings leave the reminder silent.

The MCP launcher also supports `PITBOX_PACKAGE` for a non-global installation.
Restart Claude Code and check `/mcp`.

Uninstall with `/plugin uninstall pitbox@pitbox`; remove the marketplace with
`/plugin marketplace remove pitbox` if no longer needed. A separately synced
`pitbox` Skill remains yours to manage through Pitbox.

## Codex

With Codex 0.163.0 or a compatible version:

```bash
codex plugin marketplace add /absolute/path/to/pitbox-package
codex plugin add pitbox@pitbox
codex plugin list
codex mcp list --json
```

The repository marketplace exposes `plugins/codex`. It adds the identical operator
Skill, a typed stdio MCP entry and a startup hook that supplies the Skill list.
Open `/hooks` in Codex and trust the hook. Restart the session after installing
or changing trust.

Codex 0.163.0 (tested for Pitbox 0.1.0, December 2026) reports `${PLUGIN_ROOT}` literally in `codex mcp list --json`.
To avoid depending on runtime expansion, this plugin uses a portable Node bootstrap, resolving the same installed
`scripts/mcp-server.mjs` used by `pitbox connect codex`. It uses `PITBOX_PACKAGE`
when set, otherwise local `npm root -g` through Node without a shell or downloads.
The workspace comes from `PITBOX_ROOT` or normal Pitbox workspace discovery.
The hook uses `${PLUGIN_ROOT}` and the same runtime lookup and settings
checks as the Claude Code hook.
OpenAI documents the [plugin-root placeholder](https://developers.openai.com/plugins/build/plugins)
and the [Windows-only `commandWindows` override](https://developers.openai.com/codex/hooks);
the Codex hook retains both fields.

Uninstall with `codex plugin remove pitbox@pitbox`, then optionally
`codex plugin marketplace remove pitbox`. A prior manual MCP entry is separate.

## Hermes

Hermes Agent 0.22.5 supported portable Agent Plugins v1 packages when tested for Pitbox 0.1.0 (December 2026). The Pitbox package
contains one registry guidance Skill and the local MCP entry. Install it from a reviewed local Git checkout (use a forward-slash
`file:///` URL on Windows):

```bash
hermes plugins install "file:///absolute/path/to/pitbox-checkout#plugins/hermes" --no-enable
hermes plugins enable pitbox
hermes plugins list
```

The local source must be a Git repository with the plugin committed. After
publication, `hermes plugins install elmokirk/pitbox/plugins/hermes --no-enable`
selects the same subdirectory. The package starts disabled; enable it explicitly.

Set `PITBOX_ROOT` to your initialized workspace's absolute path in the shell or
profile environment used to launch Hermes, then restart Hermes. Hermes starts
portable MCP processes from the plugin folder, so the workspace variable is
required even when Hermes was launched inside your workspace. The MCP bootstrap
matches Codex: Node resolves the installed CLI through local `npm root -g`, without
downloads. Set `PITBOX_PACKAGE` to the installed package folder for Volta, pnpm,
bun or another non-global layout. The entry forwards both variables through
Hermes' filtered MCP environment.

Verify the package before installation with
`hermes plugins validate /absolute/path/to/pitbox-package/plugins/hermes`.
In a fresh session, use `skills_list` to find the namespaced `pitbox-registry`
Skill and `skill_view` to load its guidance. Check that the Pitbox MCP tools are
available, then search with `registry_search` and inspect a match with
`skill_detail` (Hermes prefixes their displayed names with `mcp__pitbox__`).
The registry Skill is discovered on demand. The session list reaches the model only if
Hermes forwards the Pitbox MCP instructions. Pitbox has yet to verify that behavior.
Native validation checks package admission; it does not prove a live agent
session or model behavior. Installation, enablement and live-session checks
remain owner actions.

Remove the package with `hermes plugins remove pitbox`, then restart Hermes. For a manual MCP
alternative, see [Connect Hermes](connect-hermes.md); remove a duplicate manual
Pitbox server before enabling this plugin.

## Pi

Install the package locally:

```bash
pi install /absolute/path/to/pitbox-package
pi list
```

After npm publication, `pi install npm:pitbox` is the equivalent package route.
Restart Pi. The extension appends the reminder to the existing system prompt in
`before_agent_start`. It registers `pitbox_search` (query plus optional `k`, 1–50)
and `pitbox_skill_detail` (exact `name`). Search runs the package's own CLI using
the current Node executable; detail uses the same read-only snapshot function as
the MCP tool. It bundles no Skill, avoiding a name collision with a synced
`pitbox` Skill. This integration does not depend on Pi MCP support.

Remove with `pi remove /absolute/path/to/pitbox-package` (or `pi remove npm:pitbox`
when installed from npm), then restart Pi.

## OpenCode

Inside your workspace, preview and review the native plugin file:

```bash
pitbox connect opencode --plugin --json
pitbox connect opencode --plugin --yes
```

The command creates `opencode/plugins/pitbox.js` under `XDG_CONFIG_HOME`, or under
`~/.config` when that variable is unset. It writes a small module referencing the
installed Pitbox package. An identical file needs no changes. The command can
also back up and replace the exact 0.1.0 wrapper for this package path. A
customized file, symlink or junction blocks installation. Restart OpenCode.
For MCP configuration, follow [Connect your agents](connect-agents.md).

The installed module re-exports Pitbox's default plugin definition. Its
`setup()` registers `pitbox_search`, `pitbox_skill_detail` and the session context
reminder for OpenCode 2.x. Its `server()` registers the same tools and the
`experimental.chat.system.transform` reminder for the OpenCode 1.x object
format, available from 1.18.29. The 1.x hook emits even when Pitbox MCP is configured,
so sessions can show the list twice if the host forwards MCP instructions.
In OpenCode 2.x, the plugin defers to MCP instructions
when it finds a Pitbox MCP registration. The hook cannot tell whether that server
connected. The tools use plain JSON Schema and require no
extra SDK package. [OpenCode plugin migration guide](https://opencode.ai/docs/build/plugins/migrate-v1) (December 2026).

Tested for Pitbox 0.1.1 on Windows on 2026-12-15: OpenCode 2.5.0 with the MCP
server and the plugin, and OpenCode 1.19.3 with the plugin, also through a
wrapper written by 0.1.0. The MCP server on OpenCode 1.x, version 1.18.29 and
other systems were not run.

OpenCode 1.19.3 (tested for Pitbox 0.1.0, December 2026) accepts plain JSON
Schema tool arguments. On that version, pass `k: 5` for the usual search limit.
Keep `node` available on PATH: OpenCode runs as a Bun executable, so the plugin
starts the package CLI through Node explicitly rather than relaunching OpenCode.

The file-based installation avoids relying on npm subpath installation semantics.
OpenCode's own first-run dependency setup may require connectivity; this plugin
itself makes no network calls. To uninstall, remove only the generated
`opencode/plugins/pitbox.js` file after reviewing it, then restart OpenCode.
See [Upgrade Pitbox](upgrade.md#refresh-native-plugins) when moving the package
or updating a wrapper from 0.1.0.

## Troubleshooting and verification

- **`pitbox` not on PATH:** make the CLI available in the agent environment; the agent must ask before using an alternative installer.
- **No Skill list:** check for active, scanned Skills absent from your agent's folders
  and check `preferences.integration.session_reminder`. Restart the agent and check
  its MCP connection or plugin hook. In OpenCode 1.x the hook depends on the experimental
  system transform event. If your host omits it, add the discovery instruction from
  [Connect your agents](connect-agents.md#ask-agents-to-check-the-registry).
- **Workspace not found:** set `PITBOX_ROOT` to an initialized workspace. Native
  Pi/OpenCode tools also search parent folders and `~/pitbox`. Their error is:
  `No Pitbox workspace found. Run pitbox init, or set PITBOX_ROOT.`
- **Missing detail:** search and detail read current workspace files and installed
  copies in memory without writing or using an install-status cache. Detail returns
  `source: "live"` and `stale: false`; no report refresh is needed after direct
  file edits or changes to installed folders. Search results do not prove
  installation; inspect `installed_in` and ask the owner before installing.
- **CLI not found by Claude/Codex:** verify Node and the globally installed CLI,
  or set `PITBOX_PACKAGE`. This value is the package folder, not the workspace.
- **Hermes has no workspace or MCP tools:** set `PITBOX_ROOT` before restarting,
  check `hermes plugins list`, and remove any duplicate manual `pitbox` MCP entry.
  If the CLI cannot be found, install it or set `PITBOX_PACKAGE` and restart.
- **Hermes local install fails:** use a Git `file:///...#plugins/hermes` source,
  with the package committed, rather than a plain directory path. The published
  repository shorthand becomes usable only after publication.
- **Conflicting OpenCode file:** inspect the existing file; `--yes` cannot force
  replacement. Keep custom plugins under a different filename.

Local tests exercise manifests, Skill byte equality, exact reminder output,
fake-host tool calls against the real isolated CLI, live-detail parity, the
Codex MCP bootstrap with EOF termination, and package contents. CLI installation
checks do not establish model behavior or replace the owner's fresh-session check.
Maintain the five entry points under `plugins/`, common native tool logic under
`scripts/lib/plugin-tools.mjs`, and shared detail reads under
`scripts/lib/skill-detail.mjs`. Keep reminder wording and Skill copies synchronized
with `tests/plugins.test.mjs`; rerun `tests/e2e/plugins.e2e.mjs` after tool changes.

Related: [Connect your agents](connect-agents.md), [MCP tools](../reference/mcp-tools.md),
[Install targets](install-targets.md), [Commands](../reference/commands.md).
