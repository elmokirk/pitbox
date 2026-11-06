---
title: Install with an Agent
description: One prompt to paste into your coding agent; the agent must show every plan and ask before it applies anything.
navigation:
  group: How-To
  order: 5
---

# Install with an Agent

> Pitbox is preview-first. The prompt below keeps you in control: your agent shows you every plan and asks before any `--yes`.

## The prompt

Paste this into your coding agent (Claude Code, Codex, Cursor, OpenCode, Copilot or Pi):

```text
Install Pitbox and set up my Skill workspace.

1. Check that Node.js 22.20+ and Git are installed; report what you find.
2. Before npm publication, use the maintainer-supplied reviewed .tgz, source commit and SHA-256 checksum. Verify the checksum, then install that exact archive with npm install --global --ignore-scripts "<reviewed-archive.tgz>". After publication, use npm i -g pitbox instead. Check the resolved command path as well as its version; version 0.1.0 alone does not identify a candidate.
3. Check whether I already have a workspace; ask which folder to use if unclear.
4. Create a workspace: run pitbox init in ~/pitbox, or in a folder I name.
5. Show me the plan of every write command before applying it, and ask me before you add --yes.
6. Never apply a write command with --yes without showing me its plan first.
7. When init is done, run pitbox doctor and pitbox status in that workspace and summarize the results.

Do not edit my harness folders by hand. Do not install any Skill yet.
```

## Why the guard matters

Every Pitbox command that writes prints a plan first. In a terminal it asks before writing; with `--yes` it applies. With `--json` and without `--yes`, a command returns the plan and writes nothing, so an agent can read the plan and repeat the command with `--yes`. The prompt makes the agent use exactly that flow: preview, show, ask, apply.

Risky commands (`activate`, `sync-all`, `deactivate-selected` and others) also accept `--expect PLAN_REF`. If the workspace changed since the preview, the reference no longer matches and nothing is written. See the [JSON contract](../reference/json-contract.md).

## What your agent should not do

- Run write commands with `--yes` before you saw the plan.
- Copy Skills into harness folders by hand; `sync` exists for that.
- Ignore scan findings in a plan. High findings mean the Skill contains something you should review first; see the [security scan](../guide/security-scan.md).

## Related pages

- [Installation](../getting-started/installation.md) for the requirements and the manual path.
- [Create a workspace](../getting-started/create-a-workspace.md) for what `init` produces.
- [Connect Your Agents](./connect-agents.md) for giving an agent MCP access afterwards.
