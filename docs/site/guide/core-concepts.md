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
| **Source** | Where Skills came from: a GitHub repository, a skills.sh entry, a local folder, a ZIP or `.skill` upload, an agent folder or an agent proposal. Pitbox sets it at import; the Inbox review groups by it | `github:mattpocock/skills` |
| **Bundle** | A Skill that uses its nested Skills itself, so it activates, installs and is removed as one block. Only its author creates one | a root `SKILL.md` with nested Skills |
| **Pack** | Your own named collection of Skills from any Sources. Installs in one action and can be published as its own GitHub repository | `team-starter` |

A Skill has exactly one Source, belongs to zero or one Bundle and can be in any number of Packs. Category, Source, Bundle and Pack are separate: none of them replaces another. The `library:` field in `skill.yaml` is the legacy name for Bundle membership; it holds a Bundle root or `null`. The binding definitions are in the [glossary](https://github.com/elmokirk/pitbox/blob/main/CONTEXT.md).

## Lifecycle

```
inbox -> active <-> Off
    │               │
    │               └── installed in agents
    └── Inbox, waiting for review
```

Global `deactivate` removes verified installed copies before setting `enabled: false`. The Skill keeps `lifecycle: active` and stays under `skills/active/`. The UI shows **Off**. Invalid, divergent and legacy copies can block removal; Pitbox does not blindly purge `_disabled-` leftovers. `pitbox remove` goes further: it uninstalls every managed copy and deletes the Skill from the workspace; Git keeps its history. See [Remove a Skill](../how-to/remove-a-skill.md).

The UI calls `inbox` Inbox: in your workspace, waiting for your review. Activate it before installing it anywhere new; copies installed before import (for example through `adopt`) stay as they are. Retired means manually marked `deprecated`, blocks new installs and does not prove existing copies were removed.

`ingest-from` and `adopt` copy Skills into `skills/inbox/`; `pitbox status` lists them with lifecycle `inbox` until you `activate` them. Drop source files into `ingest/raw/` and review their import before activating them. In the local UI, **Review N Skills** opens the Inbox review grouped by Source and counts the Skills you can activate.

## Non-blocking principle

An agent may create and use a skill in its own environment without waiting for registry approval. If the agent has a local MCP connection to a checkout, `propose_skill` queues a draft there. After you review the files, scan findings and approval plan, confirming `requests approve <id>` applies the scanned proposal files to the workspace before recording the decision. New Skills go to Inbox; existing Skills keep their lifecycle, and installed copies stay unchanged. High findings block proposal approval unless you record a reviewed reason with `--allow-findings <reason>`. Lifecycle, sync and remove approval records a decision only; review and run the requested action separately. An `install-source` request (install a published Pack or a GitHub Skill library) is the exception: its approval runs the same reviewed `add --install` plan, and you accept any High findings yourself. See [Review agent requests](../how-to/review-agent-requests.md). No MCP approval poll or automatic activation is implemented. The agent can check a filed request's decision with the read-only `request_status` tool; see [MCP tools](../reference/mcp-tools.md#check-a-request-decision).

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

## Project install

A project install is a copy of a reviewed workspace Skill in one project's `.claude/skills` or `.agents/skills`, made with `pitbox project`. It is not a global install, and Pitbox keeps no list of projects. See [Project Skills](../how-to/project-skills.md).

## Related pages

- [Skill lifecycle](./skill-lifecycle.md) for import and activation.
- [Connect agents](../how-to/connect-agents.md) for the MCP request flow.
- [Commands](../reference/commands.md) for CLI examples.
- [MCP tools](../reference/mcp-tools.md) for local agent requests.
