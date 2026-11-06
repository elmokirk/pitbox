---
title: Capability Hub
description: Navigate Pitbox features, commands, tools, and planned work.
navigation:
  group: Getting Started
  order: 3
---

# Capability Hub

[Native agent plugins](how-to/install-plugins.md): install Claude Code, Codex, Pi or OpenCode integration with registry reminders and discovery tools.

[Installation states](guide/installation-states.md): per-target classification shared by CLI, MCP, badges and accessible logo shapes; reviewed comparison and recovery actions.

[Skill change history](guide/change-history.md): Updated and Updated by in the Skills table, Skill page, registry JSON and MCP detail; client attribution and safe preview refresh.
[Workspace tags](how-to/edit-tags.md): suggestions by usage, single and bulk reviewed edits, Unicode normalization and case-insensitive spelling, CLI/MCP vocabulary counts.

[Workspace health](how-to/check-health.md): registry freshness, target access, bounded MCP handshake, UI build, private-state ignore coverage and size hints; offline E2E and stress checks for contributors.

Current contextual Skill reading uses a modal and bounded canonical bundle-file APIs. See [Skill bundle files](reference/skill-bundle-files.md).

> Every Pitbox capability in one place. Click through to detailed documentation. For the complete per-feature CLI/MCP/UI ownership table, see [Feature Mapping](../product/FEATURE-MAPPING.md).

## Local UI

Start it with [`pitbox ui`](how-to/use-the-local-ui.md), optionally with `--port` or `--no-open`. The installed package contains the built local server.

| Capability | What | Reference |
|---|---|---|
| Four-view Nuxt workbench | Skills search and full-text reader, installation audit, URL/file intake and complete request review, private Pack membership | [Use the Local UI](how-to/use-the-local-ui.md) |
| Nuxt UI design system | Light-default list-first UI, purple light/dark toggle, local Lexend/Spline fonts, central tokens and contextual actions | [Use the Local UI](how-to/use-the-local-ui.md) |
| Preview and receipts | CLI plan refs gate selected sync, global deactivation, adoption, ingest, activation, Pack edits and request decisions; verify observed state after execution | [Use the Local UI](how-to/use-the-local-ui.md) |
| Safe Markdown reader | Render SKILL.md headings/lists/code, keep raw HTML and images inert, retain full source/copy | [Use the Local UI](how-to/use-the-local-ui.md) |
| MCP setup assistant | Per-client project configuration and bounded server-only probe; client connection stays unknown until separately verified | [Connect agents](how-to/connect-agents.md) |

## Registry & Governance

| Capability | What | Reference |
|---|---|---|
| Git-backed registry | Skills with provenance, versions, and lifecycle | [Core concepts](guide/core-concepts.md) |
| Ingest from a source | npx command with `--skill`, skills.sh detail URL, GitHub URL, folder, ZIP or `.skill` | [Quickstart](getting-started/quickstart.md) |
| Partial staging | Report collisions while staging eligible units | [Skill lifecycle](guide/skill-lifecycle.md) |
| Governed activation | Preview and confirm in-progress to active without installing | [Local workflows](reference/local-workflows.md) |
| Private Packs | Curate named, explicit member lists with revision checks | [Local workflows](reference/local-workflows.md) |
| Standalone Pack repositories | Audited export, Claude marketplace, pinned external references, generated-file checks | [Publish a Pack](how-to/publish-a-pack.md) |
| Quick add and status | `pitbox add` aliases ingest-from; bare `pitbox` shows next steps | [Commands](reference/commands.md) |
| Authors and duplicates | Display canonical author separately from handle/origin; audit equal normalized Skill content without modifying sources | [Authors and duplicate audit](reference/duplicate-audit.md) |
| BM25 registry search | Same lexical CLI ranking for local UI and local MCP; no automatic Agent pre-selection | [Commands](reference/commands.md#read-only) |
| Ingest queue | Inbox candidates stay outside the governed Registry until validated promotion | [Core concepts](guide/core-concepts.md) |
| Source adapter contract | Project-folder adoption is implemented; other adapters are planned | Source adapter contract |
| Library bundles | Router bundles can be installed as a unit | [Skill lifecycle](guide/skill-lifecycle.md) |
| Dependency tracking | Compare pins with the npm version | [Commands](reference/commands.md#read-only) |
| Publication audit | Detect privacy blockers before reviewed standalone Pack exports | [Commands](reference/commands.md) |

## Sync & Harnesses

| Feature | What | Reference |
|---|---|---|
| Sync single skill | Choose skills/targets in a terminal or pass explicit names in scripts | [Sync skills](how-to/sync-skills.md) |
| Sync all | Batch active skills by source and target, with progress | [Sync skills](how-to/sync-skills.md) |
| Selected batches | Preview selected Skill sync or global deactivation with local receipts | [Local workflows](reference/local-workflows.md) |
| Link mode | Report the requested mode and inspect the actual installation | [Sync skills](how-to/sync-skills.md) |
| Harness audit | Inspect universal and legacy-only installs, drift, and actual library router checks | [Sync skills](how-to/sync-skills.md) |
| Harness sync --align | Align harness sets and refresh behind-copies | [Commands: harness sync](reference/commands.md#mutating) |
| Deactivate | Remove verified copies before disabling globally; target-specific unsync preserves lifecycle | [Skill lifecycle](guide/skill-lifecycle.md) |

## Multi-Agent Control (MCP)

| Feature | What | Reference |
|---|---|---|
| Proposals | Queue a draft; reviewed approval applies its files to the workspace | [Connect agents](how-to/connect-agents.md) |
| Sync request | Queue an installation request for owner review | [MCP tools](reference/mcp-tools.md) |
| Rate limiting | Proposal cap per agent per day | [Settings](reference/settings.md) |
| Approval queue | List, approve, deny, and dedupe; proposals apply, other kinds name a next command | [Commands](reference/commands.md#mutating) |
| Request detail | Local full draft read including files, questions and answers | [Local workflows](reference/local-workflows.md) |

## Quality & Audit

| Feature | What | Reference |
|---|---|---|
| Security scan | Scan ingest/adopt/update/proposals and current sync bytes; strict mode blocks high findings and stale scan receipts | [Security scan](guide/security-scan.md) |
| Trigger audit | Text-only overlap report, default top 50 pairs; no model-misfire rate or exhaustive Pack audit | [Commands](reference/commands.md#read-only) |
| Drift detection | behind / ahead / content / broken / renamed-away | [Commands](reference/commands.md#read-only) |
| Router check | Inspect routers in synced library bundles | [Commands](reference/commands.md#read-only) |
| Dependency check | Compare pinned skills CLI with npm | [Commands](reference/commands.md#read-only) |
| Update all | Check GitHub sources; apply with a matching plan reference and explicit review of high findings | [Update all](reference/update-all.md) |
| Checkpoint gate | Validate, test and lint explicitly staged files without auto-staging private queue or runtime state | [Commands](reference/commands.md#mutating) |
| Operations log | Inspect recorded mutations | [Commands](reference/commands.md#read-only) |

## Infrastructure

| Feature | What | Reference |
|---|---|---|
| JSON output | Documented envelope on supported command paths | [JSON contract](reference/json-contract.md) |
| Atomic writes | Registry build uses locking and atomic projection writes | [Commands](reference/commands.md#mutating) |
| MCP server | Local stdio | [Connect agents](how-to/connect-agents.md) |
| Installer | npm global install | [Installation](getting-started/installation.md) |

## Planned work

See the [public roadmap](roadmap.md) for planned features and their lanes. Install the current CLI with `npm i -g pitbox`; standalone Packs use the [Pack publication flow](how-to/publish-a-pack.md).

---

## Quick navigation

- Start with [installation](getting-started/installation.md) and [quickstart](getting-started/quickstart.md).
- Read [core concepts](guide/core-concepts.md) for the registry model.
- Use [connect agents](how-to/connect-agents.md) for local MCP setup.
- Use the local UI to review and plan actions in four views.
- Look up a command in the [command reference](reference/commands.md).
- Check [troubleshooting](how-to/troubleshoot.md) for failure recovery.

Batch staging and init adoption: [Create a workspace](getting-started/create-a-workspace.md). Read-only installation and request differences: [Compare copies](reference/diff.md). Apply agent drafts: [Review requests](how-to/review-agent-requests.md).
Choose [install folders](./how-to/install-targets.md) for per-target installation, selected removal and duplicate visibility warnings. Every overwritten copied install is backed up; failed external refreshes restore the old copy. Receipts list backups and retention removes expired copies after successful writes.
