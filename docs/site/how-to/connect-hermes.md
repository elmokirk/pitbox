---
title: Connect Hermes Agent
description: Let Hermes read shared Skills and use the local Pitbox MCP server through its own configuration.
navigation:
  group: How-To
  order: 130
---

# Connect Hermes Agent

Hermes is not an install target in Pitbox v0.1. It reads shared Skills and connects
to Pitbox through its own configuration. Install the CLI and
[create a workspace](../getting-started/create-a-workspace.md) first.
Back up `~/.hermes/config.yaml` before editing, and merge the following keys into
existing sections rather than creating duplicate YAML keys.

A native Hermes plugin: see [Install plugins](install-plugins.md#hermes).
Choose one MCP integration; do not register the same server twice.

## Step 1: Read General agents Skills

Add the shared folder to `skills.external_dirs`:

```yaml
skills:
  external_dirs:
    - "~/.agents/skills"
```

Keep any existing external directories. Pitbox writes Skills for this setup only to General agents (`~/.agents/skills`);
the list above points Hermes at that folder. How Hermes resolves `~` and same-name
copies was not checked against a dated source; avoid same-name copies in its own Skills folder.

## Step 2: Connect the Pitbox MCP server

Merge this entry into `mcp_servers`:

```yaml
mcp_servers:
  pitbox:
    command: node
    args:
      - "/absolute/path/to/pitbox-package/scripts/mcp-server.mjs"
    env:
      PITBOX_ROOT: "/absolute/path/to/your-workspace"
```

Replace both placeholders with absolute paths. The package folder is the installed
CLI, not the workspace. For a global npm installation, `npm root -g` identifies
the modules folder; its `pitbox` subfolder contains the server script.
Use forward slashes in Windows YAML paths. Keep Node available on PATH.
This is the same `node` command, package server script and `PITBOX_ROOT` environment
entry used by `pitbox connect` for other clients. Pitbox does not edit Hermes
configuration automatically.

## Verify

Restart Hermes after saving. Run `hermes mcp list` to confirm that `pitbox` is
configured; listing alone does not prove a working connection. In a new Hermes
session, ask it to call `registry_search` for a known Skill and inspect its startup
Skills listing for a Skill installed in General agents. Search results do not
install anything. See [agent requests](review-agent-requests.md) for approval.

## Undo and troubleshooting

Remove only `mcp_servers.pitbox` and the `~/.agents/skills` item you added to
`skills.external_dirs`, or restore your backup if there have been no later edits.
Restart Hermes. Leave the shared folder and other clients' settings intact.

If Skills are missing, check the shared folder contains valid `SKILL.md` files
and review Hermes's startup diagnostics for name collisions. If MCP fails,
check the absolute package path, Node on PATH and the workspace marker.
After moving the package, update the script path.

Related: [Connect your agents](connect-agents.md),
[Choose install folders](install-targets.md), [MCP tools](../reference/mcp-tools.md),
[Troubleshooting](troubleshoot.md).
