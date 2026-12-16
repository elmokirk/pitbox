---
title: Connect Your Agents
description: Give Claude Code, Codex and OpenCode access to your Pitbox registry over the local stdio MCP server.
navigation:
  group: How-To
  order: 120
---

# Connect Your Agents

For Hermes, follow [Connect Hermes Agent](connect-hermes.md) to configure shared Skills and MCP in its own YAML file.

> The Pitbox MCP server runs locally over stdio, started by your agent client. It opens no network port.

## Overview

For a native registry reminder and discovery tools in Claude Code, Codex, Pi or
OpenCode, follow [Install native agent plugins](install-plugins.md). OpenCode's
`pitbox connect opencode --plugin` route previews a native plugin file separately
from the MCP configuration below.

A connected agent can:
- **Read** the registry (search, Skill detail, drift report)
- **Request** installation of a Skill (`pitbox requests approve` applies it)
- **Propose** a Skill it wrote locally (applied with `pitbox requests approve`)

Requests and proposals write queue files. Over MCP alone (request mode) they cannot install a Skill or promote a draft; `pitbox requests approve` applies them. An agent that also has a shell has your rights ([trust model](../guide/trust-model.md)).

Install the CLI and create a workspace first:

```bash
npm i -g @pitbox/cli
pitbox init
pitbox doctor
```

The default `~/pitbox` is found from anywhere. The server uses `PITBOX_ROOT` if
set, which must point to a workspace marked `product: pitbox` in
`registry/skills.yaml`. An invalid override stops tool calls. Otherwise it searches
upward from the client folder for that marker, then tries marked `~/pitbox`.

## Connect from the local app

1. Open **Connect agents**. Select Codex, OpenCode or Claude Code to copy its connection preview command. Run it in your agent project and review the plan before applying it. For Pi, use the plugin guide. For Hermes, open **Other agents and remote hosts**.
2. Select **Check local server**. Pitbox starts its local server, checks that it can respond and reports how many tools it advertises. The check neither registers an agent nor writes its configuration.
3. Open your agent's MCP status to verify its connection. For example, run `/mcp` in Claude Code. The app reports the agent connection as unknown.

If the server check is blocked or incomplete, follow the displayed hint and use **Check local server** again. Include the displayed code when asking for help.

## Step 1: Register the MCP server

Pick one route per client. Do not combine the Claude Code plugin with `pitbox connect claude-code`, or Claude Code starts two Pitbox servers.

### Claude Code: plugin (recommended)

The plugin installs the `pitbox` operator Skill and registers the MCP server in one step. In Claude Code:

```text
/plugin marketplace add elmokirk/pitbox
/plugin install pitbox@pitbox
```

Restart Claude Code, then start it inside your workspace (or set `PITBOX_ROOT`). `/mcp` lists `plugin:pitbox:pitbox` as connected. The plugin carries no copy of the CLI: its launcher finds the installed `@pitbox/cli` package (folder `@pitbox/cli` under `npm root -g`). Set `PITBOX_PACKAGE` to the package folder if you installed it elsewhere.

### Any client: `pitbox connect`

`connect` writes the MCP entry for one client and pins your workspace through `PITBOX_ROOT`. Run it inside the workspace:

```bash
pitbox connect codex          # preview: shows the target file and entry, writes nothing
pitbox connect codex --yes    # back up the config, then write or merge the entry
```

| Client | Where the entry goes |
|---|---|
| `claude-code` | User scope through `claude mcp add --scope user`; `--project` selects `.mcp.json` in the current folder |
| `codex` | `[mcp_servers.pitbox]` in `~/.codex/config.toml` |
| `opencode` | Existing `opencode.json` in the current folder, then an existing global `opencode.json`, then a new `opencode.json` in the current folder |

For OpenCode, the global directory is `$XDG_CONFIG_HOME/opencode` or
`~/.config/opencode` when `XDG_CONFIG_HOME` is unset. Run
`pitbox connect opencode --json` and check `configFile` before applying. A new
MCP file is project-local, which keeps the initial connection scoped to the
folder you choose. The separate `--plugin` command installs into the global
plugin directory for OpenCode's file discovery. [Install the OpenCode plugin](install-plugins.md#opencode).

Pitbox writes a typed `mcp.pitbox` entry for shared OpenCode 1.x and 2.x
configuration. OpenCode 2.x also accepts the native `mcp.servers.pitbox`
layout. If that entry already exists in the selected file, Pitbox leaves it
for you to review. [OpenCode 2.x migration guide](https://opencode.ai/docs/migrate-v1#mcp-servers) (December 2026).

Safety rules:

- Claude Code first runs `claude mcp get pitbox` to distinguish an identical user entry from a conflicting entry or a missing entry. The preview prints the exact add command, including quoted paths. Without `claude` on PATH, Pitbox prints that command for you to run after installing Claude Code; it does not claim configuration succeeded. Pitbox never edits `.claude.json` directly.
- To keep configuration local to a project, preview `pitbox connect claude-code --project --json`, then run `pitbox connect claude-code --project --yes` after review. This merges `.mcp.json` using the file safeguards below.

- An identical existing entry is a no-op (`already configured`). A different `pitbox` entry blocks the write; reconcile it by hand. `--yes` never forces a replacement.
- Existing config files are backed up byte for byte before an atomic replacement. Other entries stay intact.
- Symlinked config files and symlinked or junctioned parent folders are refused.
- `--yes` evaluates a fresh plan. If another program changes the config during the write, the command stops.

Restart the client afterwards and approve MCP access when it asks.

### Manual entries

If you prefer to edit configs yourself, use the absolute path of the installed package (`npm root -g`, then `@pitbox/cli/scripts/mcp-server.mjs`) and your workspace path:

```bash
claude mcp add --scope user pitbox --env PITBOX_ROOT=<workspace> -- node <package>/scripts/mcp-server.mjs
```

```toml
# ~/.codex/config.toml
[mcp_servers.pitbox]
command = "node"
args = ["<package>/scripts/mcp-server.mjs"]

[mcp_servers.pitbox.env]
PITBOX_ROOT = "<workspace>"
```

For OpenCode, the example uses the entry shape shared by both generations.

```json
{
  "mcp": {
    "pitbox": {
      "type": "local",
      "command": ["node", "<package>/scripts/mcp-server.mjs"],
      "environment": { "PITBOX_ROOT": "<workspace>" }
    }
  }
}
```

Pi's native Pitbox package provides local discovery tools without an MCP configuration. For MCP in Pi, choose and configure an MCP extension supported by your Pi installation; there is no built-in Pitbox MCP config writer for Pi. See [Install plugins](install-plugins.md#pi).

### Optional Codex discovery profile

For a standalone `pitbox` registration in Codex, add this line under the existing `[mcp_servers.pitbox]` table in `~/.codex/config.toml`, then restart Codex.

```toml
enabled_tools = ["registry_search", "skill_detail"]
```

This profile exposes the two discovery tools to Codex. Add `lifecycle_request` and `request_status` to the list if you want to queue and follow sync requests from Codex. You set the list manually. `pitbox connect` leaves it to you. [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

### Troubleshooting

- **Tool calls fail with "No Pitbox workspace found":** start the client inside the workspace or set `PITBOX_ROOT`.
- **Plugin server not connected / "Pitbox CLI not found":** install the CLI (`npm i -g @pitbox/cli`), or set `PITBOX_PACKAGE`, then restart Claude Code.
- **`config.toml already has a different [mcp_servers.pitbox] entry`:** review the existing entry; `connect` will not overwrite it.
- **Claude CLI missing or inspection failed:** install Claude Code or resolve `claude mcp get pitbox` first, then preview again. A different Pitbox entry needs manual review before adding one.
- **Invalid JSON or plain-object error:** repair the config root or the MCP container before retrying.
- **Absolute home required:** set `USERPROFILE` or `HOME` to an absolute path.

## External Skill links and other clients

When you ask to install a Skill from GitHub, skills.sh or an `npx skills add` command, use `pitbox add <source>` to preview it. The CLI works without MCP: show the plan, ask which agents before adding `--install <targets>`, and confirm the exact plan before `--yes --expect PLAN_REF`. If the CLI is missing from PATH, ask before falling back. [Native plugin reminders](install-plugins.md#route-skill-installation-requests-through-pitbox) keep this guidance short and advisory; they never intercept commands.

In **Connect agents**, open **Other agents and remote hosts** for [Hermes](connect-hermes.md), [Docker or VPS connections](connect-remote-agents.md) and a generic stdio example. Fill in the package and workspace placeholders locally. Remote connections run over SSH and the MCP server opens no port.

## Step 2: See available skills

```
registry_search {query: "pdf", k: 5}
```

`registry_status` lists the full inventory; `skill_detail` returns one entry with the start of its SKILL.md.

### Ask agents to check the registry

Copy this line into your project's `AGENTS.md` or `CLAUDE.md` after connecting
the Pitbox MCP server:

```text
Before non-trivial tasks, call the Pitbox MCP tool registry_search for relevant Skills, then skill_detail for a match. Finding a Skill does not install it; if installation is needed, request it with lifecycle_request (action: "sync", skill: "<name>", targets: ["<target-id>"]) and wait for the owner to review and install it.
```

Search and detail read current workspace files and installed copies without
requiring a registry report refresh. A request enters the
Inbox; it does not install files or grant approval.

## Step 3: Propose a skill the agent wrote

```
propose_skill {
  name: "my-agent-skill",
  description: "What this skill does",
  agent: "example-agent",
  files: [{path: "SKILL.md", content: "---\nname: my-agent-skill\ndescription: Use when reviewing project examples.\n---\nbody"}],
  questions: [{q: "Should this live in the team folder?"}]
}
```

`agent` is an unauthenticated kebab-case label; there is no registration step. Limits default to 5 proposals per label per UTC day, 20 per day across all labels, and 50 pending proposals. Changing labels does not bypass the global limit. The agent can continue using its own local skill. The proposal lands in the queue. Missing decision markers are repaired with bounded file reads on the first proposal count or when the pending queue is full, including older decisions and interrupted decision writes. Daily quotas still count decided requests. To record a decision:

```bash
pitbox requests approve <id> --answers "reviewed"
```

Approval preserves the submitted files, questions and answers and applies proposed files after review. New Skills go to Inbox; existing Skills keep their lifecycle. Use `requests show <id> --diff --json` first, then preview approval and apply with `--yes --expect PLAN_REF`. See [Review agent requests](review-agent-requests.md) for scan blocking and troubleshooting.

## Step 4: Request installation of a registry skill

```
lifecycle_request {skill: "your-skill", action: "sync", targets: ["claude-code", "agents"]}
```

`pitbox requests approve <id>` shows the sync plan for every requested target and applies it in that step; check the target IDs and the Skill's lifecycle in that preview. The agent can check what happened to a filed request or proposal with the read-only `request_status` tool. [MCP tools](../reference/mcp-tools.md#check-a-request-decision)

## Step 5: Process the queue

```bash
pitbox requests list
pitbox requests show <id>
pitbox requests approve <id>
pitbox requests deny <id> --reason "not ready"
pitbox requests dedupe
```

## Related pages

- [MCP tools](../reference/mcp-tools.md) for the tool inputs and results.
- [Core concepts](../guide/core-concepts.md) for the registry model.
- [Troubleshooting](./troubleshoot.md) for connection failures.

Supported: Claude Code, Codex, Grok Build, OpenCode and Pi: global skill sync, plus project installs from your workspace (pitbox project). See [Project Skills](project-skills.md).

Claude Code has its own folder; Codex, Grok Build, OpenCode and Pi share ~/.agents/skills, so Pitbox switches them on and off together. Pitbox counts Pi as a reader of General agents (`~/.agents/skills`; source and date in [Supported agents](../reference/harnesses.md)); its own folder is optional and only for Pi-only Skills; see [Shared folder or the agent's own folder](install-targets.md#shared-folder-or-the-agents-own-folder).
