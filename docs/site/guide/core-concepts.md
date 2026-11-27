---
title: Core Concepts
description: Understand how the workspace registry and agent installations fit together.
navigation:
  group: Guide
  order: 10
---

# Core Concepts

> Use the registry to manage source skills and audit their installed copies.

## The one rule

Skill folders and their `skill.yaml` manifests are the canonical source. The registry is a generated index. Agent folders hold installed copies.

```mermaid
flowchart LR
  S[Skill folders and manifests] --> R[Generated registry]
  S --> P[Reviewed sync plan]
  P --> A[Installed agent copies]
  A --> D[Audit and compare]
  D --> P
```

Governed Skill source lives in workspace folders under `skills/`. `pitbox registry build` generates `registry/skills.yaml` from those files. `pitbox sync` installs into configured agent folders; `pitbox harness audit` reports drift in those installations. MCP reads and request queues do not install a Skill in a remote container.

## Ways to organize Skills

| Term | Meaning | Example |
|---|---|---|
| **Category** (Area in the UI) | Storage folder, 8 fixed: `engineering`, `creative`, `business`, `knowledge`, `productivity`, `pm`, `meta`, `misc` | `engineering` |
| **Library** | Installable bundle with a router SKILL.md | `your-library` |
| **Family** | Origin group without a router | skills from one upstream repository |

A skill's `library:` field references a real bundle or is `null`. Category and library are different fields.

## Lifecycle

```
inbox -> active <-> Off
    │               │
    │               └── synced to agents
    └── Inbox, waiting for review
```

Global `deactivate` removes verified installed copies before setting `enabled: false`. The Skill keeps `lifecycle: active` and stays under `skills/active/`. The UI shows **Off**. Invalid, divergent and legacy copies can block removal; Pitbox does not blindly purge `_disabled-` leftovers.

The UI calls `inbox` Inbox: in your workspace, waiting for your review. Activate it before installing it anywhere new; copies installed before import (for example through `adopt`) stay as they are. Retired means manually marked `deprecated`, blocks new installs and does not prove existing copies were removed.

`ingest-from` and `adopt` copy Skills into `skills/inbox/`; `pitbox status` lists them with lifecycle `inbox` until you `activate` them. Drop source files into `ingest/raw/` and review their import before activating them. In the local UI, **To review** opens the Skills list filtered to Inbox and counts the bundle roots you can activate.

## Non-blocking principle

An agent may create and use a skill in its own environment without waiting for registry approval. If the agent has a local MCP connection to a checkout, `propose_skill` queues a draft there. After you review the files, scan findings and approval plan, confirming `requests approve <id>` applies the scanned proposal files to the workspace before recording the decision. New Skills go to Inbox; existing Skills keep their lifecycle, and installed copies stay unchanged. High findings block proposal approval unless you record a reviewed reason with `--allow-findings <reason>`. Lifecycle and sync approval records a decision only; review and run the requested action separately. See [Review agent requests](../how-to/review-agent-requests.md). No MCP approval poll or automatic activation is implemented. The agent can check a filed request's decision with the read-only `request_status` tool; see [MCP tools](../reference/mcp-tools.md#check-a-request-decision).

## The JSON contract

Supported commands such as `sync` emit an envelope with `--json`:

```json
{
  "schema_version": 1,
  "command": "sync",
  "ok": true,
  "plan": [],
  "actions": [{"type": "sync", "target": "skill -> claude-code", "result": "completed"}],
  "errors": [],
  "warnings": [],
  "suggestions": [],
  "data": {}
}
```

On the documented `sync --json` path, inspect `ok`, `errors`, `plan`, and `actions`. Other commands may have different confirmation and output behavior. See the JSON reference.

## Related pages

- [Skill lifecycle](./skill-lifecycle.md) for import and activation.
- [Connect agents](../how-to/connect-agents.md) for the MCP request flow.
- [Commands](../reference/commands.md) for CLI examples.
- [MCP tools](../reference/mcp-tools.md) for local agent requests.
