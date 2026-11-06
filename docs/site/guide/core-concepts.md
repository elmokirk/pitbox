---
title: Core Concepts
description: "The mental model: registry, harnesses, non-blocking"
navigation:
  group: Guide
  order: 1
---

# Core Concepts

> Use the registry to manage source skills and audit their installed copies.

## The one rule

**The Registry is the source of truth. Harnesses are projections.**

```
┌─────────────────────────────┐         ┌──────────────────────────┐
│  Registry (Git workspace)   │ ──sync→ │  Harnesses (projections) │
│                             │         │                          │
│  skills/active/...          │         │  harness skill folders   │
│  + skill.yaml (governed)    │         │  on accessible hosts     │
│  + provenance               │         │  (sync installs copies)  │
│  registry/skills.yaml       │         │                          │
│  + operations.jsonl (audit) │         └──────────────────────────┘
└─────────────────────────────┘
```

Governed skill source lives in the registry. `pitbox sync` installs into configured harness directories; `pitbox harness audit` reports drift in those installations. MCP reads and request queues do not install a skill in a remote container.

## Three taxonomy terms (never conflated)

| Term | Meaning | Example |
|---|---|---|
| **Category** (Area in the UI) | Storage folder, 8 fixed: `engineering`, `creative`, `business`, `knowledge`, `productivity`, `pm`, `meta`, `misc` | `engineering` |
| **Library** | Installable bundle with a router SKILL.md | `your-library` |
| **Family** | Origin group without a router | skills from one upstream repository |

A skill's `library:` field references a real bundle or is `null`. Category and library are different fields.

## Lifecycle

```
in-progress ←──→ active
    │               │
    │               └── synced to harnesses
    └── staged, NOT in harnesses
```

**K1 rule:** `deactivate` = deinstalled from harnesses + `_disabled-` leftovers purged. The Registry keeps the skill (lifecycle → `in-progress`).

The UI calls `in-progress` Staged for review. Turn off returns a Skill there. Retired means manually marked `deprecated`, blocks new installs and does not prove existing copies were removed.

`ingest-from` and `adopt` stage Skills under `skills/in-progress/`; `pitbox status` lists them with lifecycle `in-progress` until you `activate` them. Files under `skills/in-progress/inbox/` are ignored.

## Non-blocking principle

An agent may create and use a skill in its own environment without waiting for registry approval. If the agent has a local MCP connection to a checkout, `propose_skill` queues a draft there. `requests approve <id>` records a decision; the owner must separately inspect and stage the draft. No MCP approval poll or automatic activation is implemented. The agent can check a filed request's decision with the read-only `request_status` tool; see [MCP tools](../reference/mcp-tools.md#check-a-request-decision).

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

- [Skill lifecycle](./skill-lifecycle.md) for staging and activation.
- [Connect agents](../how-to/connect-agents.md) for the MCP request flow.
- [Commands](../reference/commands.md) for CLI examples.
- [MCP tools](../reference/mcp-tools.md) for local agent requests.
