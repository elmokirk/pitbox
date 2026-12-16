---
title: Connect Remote Agents
description: Reach the local Pitbox MCP server from an agent on another machine over SSH, with no port and no new code.
navigation:
  group: How-To
  order: 140
---

# Connect Remote Agents

> The Pitbox MCP server is stdio only. An agent on another machine runs it on your PC through SSH; only SSH needs network access.

## Overview

The MCP server opens no port. A remote agent host (a VPS or a container) starts the server through SSH, and the server keeps running on your PC with your workspace. MCP write tools create requests; `pitbox requests approve` on the PC applies them. SSH access grants the permissions of that PC user, so the request queue is not an access restriction on the SSH account itself.

Prerequisites on the PC that holds the workspace:

- The Pitbox CLI installed globally (`npm i -g @pitbox/cli`) and a working workspace.
- OpenSSH Server installed and running.
- An address the agent host can reach: a tailnet address (for example with Tailscale) or a LAN address.
- Key-based login for the SSH user, so the MCP server starts without a password prompt.

## Step 1: Pin the workspace on the PC

Set `PITBOX_ROOT` in the PC user's environment, pointing at the workspace folder. SSH sessions on Windows do not take environment variables from the client, so the server resolves the workspace on the PC side. Run `pitbox doctor` on the PC to confirm the workspace is found.

## Step 2: Point the remote client at the server

Any agent client that supports stdio MCP servers over a command works. For a client with a YAML config (here Hermes on a VPS or in a container):

```yaml
# ~/.hermes/config.yaml on the agent host
mcp_servers:
  pitbox:
    command: ssh
    args: ["-T", "me@my-pc", "node", "<npm root -g>/@pitbox/cli/scripts/mcp-server.mjs"]
```

Replace `me@my-pc` with your SSH user and address, and `<npm root -g>` with the global npm root on the PC (run `npm root -g` on the PC). The server binary lives in the installed `@pitbox/cli` package on the PC (`<npm root -g>/@pitbox/cli`); nothing is installed on the agent host.

A container on the same PC reaches the PC through `host.docker.internal` instead of an external address.

## Step 3: Check what the agent can do

The remote agent gets the same tools as a local one: registry search, Skill details, drift reports, and requests. Requests land in the queue on the PC; `pitbox requests approve` there shows the plan and applies it. See the [MCP tools](../reference/mcp-tools.md) reference.

## Safety rules

- The SSH connection runs as your user on the PC. Anyone with the key can read your registry, so use a key you control and a host you trust.
- The server never opens a port on its own; reachability comes from SSH alone.
- Over MCP alone (request mode) the remote agent can only queue requests. Approvals and `--yes` runs happen on the PC, in a shell there; Pitbox checks the plan, not who approves (see the [trust model](../guide/trust-model.md)). The [security model](../../../SECURITY.md) applies unchanged.

## Related pages

- [Connect Your Agents](./connect-agents.md) for local clients (Claude Code, Codex, OpenCode).
- [MCP tools](../reference/mcp-tools.md) for the tool inputs and results.
- [Settings](../reference/settings.md) for `PITBOX_ROOT` and related keys.
