---
title: How Pitbox works with your agents
description: Use installed Skills directly, discover registry Skills from chat, and control Pitbox per project.
navigation:
  group: Guide
  order: 25
---

# How Pitbox works with your agents

Your agent loads and runs Skills from its native Skill folders. Keep using its usual Skill invocation, such as `/name` or `$name` where supported. Pitbox installs reviewed Skills into those folders. Explicit native invocation stays with the agent.

An agent works with Pitbox in one of two modes. In **request mode** it has only the MCP tools: it searches, reads reviewed Skills (scanned and activated with your rights, possibly by an agent) and queues requests that `pitbox requests approve` applies. In **assist mode** it has a shell, runs `pitbox` like you would and has your rights; your agent host's permission prompt is the gate. The [trust model](./trust-model.md) explains both.

## Choose a path

| What you want to do | Where to start |
| --- | --- |
| Use an installed Skill | Invoke it in your agent as usual. |
| Find a Skill in your local registry | Ask a connected agent to use `registry_search`, then `skill_detail`. Model Context Protocol (MCP) connects the agent to Pitbox tools. For a reviewed Skill, `skill_detail` with `full: true` returns the whole Skill, so the agent can use it without installing it. That works for Skills made of instructions; a Skill that ships scripts needs an install. |
| Review drift, Packs or an installation request from chat | Use the connected tools to inspect state or queue a request. Review requests in Pitbox. |
| Bring a new source into Pitbox | Preview `pitbox add ./your-skill`. After approval, review the scan and the Inbox entry before activating and installing it. |
| Install a whole Source or a published Pack | Ask your agent to run `pitbox add owner/repo --install <agent> --brief`. If High findings appear, it shows them once and hands you the command Pitbox printed; you run that command in a terminal and confirm the findings there. See the [trust model](./trust-model.md). See [Install a whole Source](../how-to/install-a-whole-source.md). |
| Bring an existing agent installation under Pitbox management | Preview `pitbox adopt your-skill`. Adoption copies the Skill to the Inbox and preserves the installed original. |

## Read search results and request an installation

A search hit with `scope: global` has a verified canonical match in an inspected global Skill folder. A hit with `scope: registry` has no verified global match. Search shows distinct copies separately, with Source, Bundle and origin when known. The declared source URL is available as `origin_url` when present. Use the canonical Skill name for `skill_detail` and check the origin before requesting a sync. Project-folder discovery is planned.

Paste this request into a connected agent.

> Search the Pitbox registry for a Skill that helps review release notes. Show me its canonical name, scope and origin, then inspect its details. Ask before queuing an installation request.

To request an install, use `lifecycle_request` with `action: sync` and the intended target. The agent can follow up with `request_status`. When you approve the request with `pitbox requests approve <id>`, Pitbox shows the sync plan and installs the Skill in that step. To request a whole Source or a published Pack, the agent uses `action: install-source` with `source: owner/repo` and explicit targets; approving it runs the reviewed `add --install` plan, and accepting High findings needs an interactive confirmation by default. A request never carries that acceptance. [Review agent requests](../how-to/review-agent-requests.md).

## Control Pitbox per project

At session start, Pitbox can show up to eight active registry Skills, in alphabetical order by name, that pass the scan gate and are absent from the agent's global Skill folders. Project copies are outside this check, so a Skill installed only in a project may still appear in the list. Each line shows a name and the first 80 description characters at most. This excerpt can cut off the author's “Use when” guidance. Long names can reduce the number of entries within the 1,000-character limit. Ask your agent to search the registry for Skills beyond the list.

The header tells the agent to read a matching registry Skill with the Pitbox detail tool before following it. In two runs of the instruction-first wording on OpenCode 2.5.0 on December 15, 2026, GLM 5.3 Flash used the matching registry Skill in 18 of 18 attempts and GPT-6 Luna in 10 of 18. GPT-6 Luna sometimes tried the app's own Skill loader first. Both models made zero Pitbox calls when an installed Skill fit or when no Skill fit. The observation covers two models and one host.

Claude Code and OpenCode 2.x pass the list from MCP instructions to the model. In these hosts, the plugin defers to the configured Pitbox server. In OpenCode, the hook can see the registration but cannot tell whether the connection succeeded. Codex and OpenCode 1.x emit through the plugin even when MCP is configured, so either can show the list twice if the host also forwards MCP instructions. Pi supplies the list through its plugin. In [Hermes](../how-to/install-plugins.md#hermes), the list reaches the session only if Hermes forwards the MCP instructions to the model. Pitbox has yet to verify that behavior.

A trusted MCP registration binds a project through `PITBOX_PROJECT`. In a bound project with `preferences.integration.enabled=false`, Pitbox tool calls return `PITBOX_DISABLED_IN_PROJECT` and reminders stay silent. The agent may still list Pitbox tools. Set `preferences.integration.session_reminder=false` to hide the Skill list in both MCP and plugins while keeping the tools available. [Turn Pitbox off for one project](../how-to/turn-pitbox-off-for-one-project.md).

## Planned capabilities

`pitbox hook`, `pitbox suggest` and `pitbox usage` are reserved for future work. The planned settings include `preferences.discovery.suggestions`, `preferences.discovery.min_score`, `preferences.usage.enabled` and `preferences.install_guard`. A file manifest for Skills over MCP and a team policies layer are also planned. Usage insights and authenticated team access to Packs are planned separately.

- [Connect your agents](../how-to/connect-agents.md)
- [MCP tools](../reference/mcp-tools.md)
- [Settings reference](../reference/settings.md)
- [Skill lifecycle](skill-lifecycle.md)
