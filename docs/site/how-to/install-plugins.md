---
title: Install Native Agent Plugins
description: Install Pitbox in Claude Code, Codex, Hermes, Pi or OpenCode with a registry reminder and local discovery tools.
navigation:
  group: How-To
  order: 110
---

# Install Native Agent Plugins

Install the Pitbox CLI and [create a workspace](../getting-started/create-a-workspace.md) first.
Workspace discovery uses `PITBOX_ROOT`, otherwise walks up from the agent's working
folder, then uses [the default workspace](../guide/workspaces.md#how-pitbox-finds-a-workspace) from `pitbox init`, then checks `~/pitbox`. An invalid explicit override never falls back.
Choose one integration per agent: remove an existing Pitbox MCP registration
before enabling a plugin that also registers MCP. The plugins remind the agent to
search before non-trivial work; they never install discovered Skills automatically.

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

This is guidance for the agent, not proof that a model follows it. Hermes loads the same reminder from its registry Skill on demand; it has no start hook. See [agent setup](../getting-started/agent-setup.md), [add command](../reference/commands.md) and [connection guide](connect-agents.md).

## Claude Code

In Claude Code, register the repository marketplace and install:

```text
/plugin marketplace add /absolute/path/to/pitbox-package
/plugin install pitbox@pitbox
```

After publication, the marketplace source can also be `elmokirk/pitbox`.
The plugin adds the `pitbox` operator Skill, the local MCP server and a
`SessionStart` reminder on startup, resume, clear and compact. The reminder script
loads the Pitbox settings code from `PITBOX_PACKAGE` when set. Otherwise it
first checks for the runtime alongside the plugin package. If it finds no
runtime there and a local npm CLI is available, the script runs `npm root -g`
through Node to locate the global installation. This lookup uses no network
and installs nothing.
The script checks the effective settings using the trusted `PITBOX_PROJECT` binding
or the session directory supplied by the host. It prints the reminder only when
both integration and reminders are enabled. An unavailable runtime or invalid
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
Skill, a typed stdio MCP entry and a SessionStart reminder. **Open `/hooks` in
Codex and trust the plugin hooks once**; Codex skips untrusted hooks. Restart the
session after installing or changing trust.

Codex 0.163.0 reports `${PLUGIN_ROOT}` literally in `codex mcp list --json`.
To avoid depending on runtime expansion, this plugin uses a portable Node bootstrap, resolving the same installed
`scripts/mcp-server.mjs` used by `pitbox connect codex`. It uses `PITBOX_PACKAGE`
when set, otherwise local `npm root -g` through Node without a shell or downloads.
The workspace comes from `PITBOX_ROOT` or normal Pitbox workspace discovery.
The hook uses `${PLUGIN_ROOT}` independently of MCP configuration. It uses the
same local runtime lookup and settings checks as the Claude Code reminder.
OpenAI documents the [plugin-root placeholder](https://developers.openai.com/plugins/build/plugins)
and the [Windows-only `commandWindows` override](https://developers.openai.com/codex/hooks);
the Codex hook retains both fields.

Uninstall with `codex plugin remove pitbox@pitbox`, then optionally
`codex plugin marketplace remove pitbox`. A prior manual MCP entry is separate.

## Hermes

Hermes Agent 0.22.5 supports portable Agent Plugins v1 packages. The Pitbox package
contains one registry-reminder Skill and the local MCP entry; it needs no Python
plugin code or hooks. Install from a reviewed local Git checkout (use a forward-slash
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
Skill and `skill_view` to load its reminder. Check that the Pitbox MCP tools are
available, then search with `registry_search` and inspect a match with
`skill_detail` (Hermes prefixes their displayed names with `mcp__pitbox__`).
The Skill is discovered on demand; this package adds no SessionStart hook.
Native validation checks package admission; it does not prove a live agent
session or model behavior. Installation, enablement and live-session checks
remain owner actions.

Remove with `hermes plugins remove pitbox`, then restart Hermes. For a manual MCP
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
installed Pitbox package. An identical file is a no-op; a different file, symlink
or junction blocks installation. It creates no MCP entry. Restart OpenCode.

The plugin exports `PitboxPlugin`, adds `pitbox_search` and `pitbox_skill_detail`,
and appends the reminder through `experimental.chat.system.transform`. The host
may omit that experimental event; the tools still work. OpenCode 1.19.3 accepts
plain JSON Schema tool arguments, so this plugin needs no additional SDK package.
OpenCode requires a `k` argument for search; use `5` for the usual limit.
Keep `node` available on PATH: OpenCode runs as a Bun executable, so the plugin
starts the package CLI through Node explicitly rather than relaunching OpenCode.

The file-based installation avoids relying on npm subpath installation semantics.
OpenCode's own first-run dependency setup may require connectivity; this plugin
itself makes no network calls. To uninstall, remove only the generated
`opencode/plugins/pitbox.js` file after reviewing it, then restart OpenCode.
After moving/reinstalling Pitbox at a different path, review and remove the old
generated file before reconnecting; conflicts are never overwritten.

## Troubleshooting and verification

- **`pitbox` not on PATH:** make the CLI available in the agent environment; the agent must ask before using an alternative installer.
- **No reminder:** restart the agent, check plugin enablement and, for Codex,
  hook trust in `/hooks`. An OpenCode host that omits the experimental event will
  not inject the reminder; add the discovery instruction from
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
