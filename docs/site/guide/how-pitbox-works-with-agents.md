---
title: How Pitbox works with your agents
description: Use installed Skills directly, discover registry Skills from chat, and control Pitbox per project.
navigation:
  group: Guide
  order: 25
---

# How Pitbox works with your agents

Your agent loads and runs Skills from its native Skill folders. Keep using its usual Skill invocation, such as `/name` or `$name` where supported. Pitbox installs reviewed Skills into those folders. Explicit native invocation stays with the agent.

## Choose a path

| What you want to do | Where to start |
| --- | --- |
| Use an installed Skill | Invoke it in your agent as usual. |
| Find a Skill in your local registry | Ask a connected agent to use `registry_search`, then `skill_detail`. Model Context Protocol (MCP) connects the agent to Pitbox tools. |
| Review drift, Packs or an installation request from chat | Use the connected tools to inspect state or queue a request. Review requests in Pitbox. |
| Bring a new source into Pitbox | Preview `pitbox add ./your-skill`. After approval, review the scan and the Inbox entry before activating and installing it. |
| Install a whole Skill library or a published Pack | Ask your agent to run `pitbox add owner/repo --install <agent> --brief`. If High findings appear, it shows them once and asks you; only on your yes does it preview again with `--accept-findings` and apply that plan. See [Install a Skill library](../how-to/install-a-skill-library.md). |
| Bring an existing agent installation under Pitbox management | Preview `pitbox adopt your-skill`. Adoption copies the Skill to the Inbox and preserves the installed original. |

## Read search results and request an installation

A search hit with `scope: global` has a verified canonical match in an inspected global Skill folder. A hit with `scope: registry` has no verified global match. Search shows distinct copies separately, with Source, Bundle and origin when known. The declared source URL is available as `origin_url` when present. Use the canonical Skill name for `skill_detail` and check the origin before requesting a sync. Project-folder discovery is planned.

Paste this request into a connected agent.

> Search the Pitbox registry for a Skill that helps review release notes. Show me its canonical name, scope and origin, then inspect its details. Ask before queuing an installation request.

To request an install, use `lifecycle_request` with `action: sync` and the intended target. The agent can follow up with `request_status`. Once you approve the request, preview and apply the separate CLI sync plan to install the Skill. To request a whole Source or a published Pack, the agent uses `action: install-source` with `source: owner/repo` and explicit targets; your approval runs the reviewed `add --install` plan, and you accept any High findings yourself. A request never carries that acceptance. [Review agent requests](../how-to/review-agent-requests.md).

## Control Pitbox per project

A supported plugin can add a fixed session reminder. Hooks provide guidance. Your agent's native controls govern tool visibility and Skill invocation.

A trusted MCP registration binds a project through `PITBOX_PROJECT`. In a bound project with `preferences.integration.enabled=false`, Pitbox tool calls return `PITBOX_DISABLED_IN_PROJECT` and reminders stay silent. The agent may still list Pitbox tools. To silence only the reminder, set `preferences.integration.session_reminder=false`. [Turn Pitbox off for one project](../how-to/turn-pitbox-off-for-one-project.md).

## Planned capabilities

`pitbox hook`, `pitbox suggest` and `pitbox usage` are reserved for future work. The planned settings include `preferences.discovery.suggestions`, `preferences.discovery.min_score`, `preferences.usage.enabled` and `preferences.install_guard`. A file manifest for Skills over MCP and a team policies layer are also planned. Usage insights and authenticated team access to Packs are planned separately.

- [Connect your agents](../how-to/connect-agents.md)
- [MCP tools](../reference/mcp-tools.md)
- [Settings reference](../reference/settings.md)
- [Skill lifecycle](skill-lifecycle.md)
