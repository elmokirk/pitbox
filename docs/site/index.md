---
title: Pitbox Docs
description: Start here for Pitbox setup, guides, references, and planned work.
navigation:
  group: Getting Started
  order: 0
---

# Pitbox Documentation

[Check agent request decisions](reference/mcp-tools.md#check-a-request-decision): use read-only `request_status` to follow pending, approved, denied or expired requests.

[Install native agent plugins](how-to/install-plugins.md): Claude Code, Codex, Hermes, Pi and OpenCode integration, registry reminders and local discovery tools.

[Installation states](guide/installation-states.md): explicit per-target states, accessible colours and shapes, and reviewed comparison actions.

[Installer recovery](how-to/sync-skills.md#recover-after-a-failed-add-installation): retain the active source after a failed add installation and retry a reviewed sync. Read the [global ownership limit](how-to/sync-skills.md#one-workspace-owns-the-global-skill-set) before using multiple workspaces.

[Organize Skills with tags](how-to/edit-tags.md): reuse workspace suggestions, review bulk edits and filter by usage counts.

> Welcome to the Pitbox documentation. Start here to understand, install, and master your agent-skill registry.

## Getting Started

| Page | Content |
|---|---|
| [Installation](getting-started/installation.md) | Reviewed local archive before publication, later npm installation, workspace and diagnostics |
| [Create a workspace](getting-started/create-a-workspace.md) | `pitbox init [path]`: a Git-versioned workspace with one example Skill |
| [Quickstart](getting-started/quickstart.md) | Stage, validate, activate and sync a Skill, then check the installation |
| [Capability Hub](capabilities.md) | Features, references, and planned work |
| [Roadmap](roadmap.md) | What ships now, what comes next, and the problem each feature solves |

## Guide

[Skill change history](guide/change-history.md): Updated, Updated by, client labels and stale previews.

| Page | Content |
|---|---|
| [Why Pitbox](guide/why-pitbox.md) | The problems it solves, who it is for, and when `npx skills` is enough |
| [Security scan](guide/security-scan.md) | Findings before approval, strict mode and rescan after hand edits |
| [Core Concepts](guide/core-concepts.md) | Registry as truth, ingest queue, lifecycle, non-blocking principle |
| [User Flows](guide/user-flows.md) | Step-by-step flows with diagrams: onboarding, upload and review, severity badges, responsive sidebar, install targets, Packs, Resolve, agent requests |
| [Skill Lifecycle](guide/skill-lifecycle.md) | Ingest → govern → activate → update and library rename → deactivate → audit |
| [Pitbox and Skills Studio](guide/pitbox-and-skills-studio.md) | Evidence-linked overlap, differences and honest current limits |

## Reference

| Page | Content |
|---|---|
| [Commands](reference/commands.md) | Ingest/approval consent and read/mutation JSON contracts |
| [Update and recovery](reference/update-all.md) | Mandatory batch plan references, high-finding review and snapshot restore |
| [Installation backups](how-to/install-targets.md#backups-before-overwriting-copies) | Preserve copied installs before overwrite, restore failed installer refreshes and retain recent backups |
| [Supported harnesses](reference/harnesses.md) | Six contract-tested global destinations, shared installations, legacy move hints and installer limits |
| [MCP Tools](reference/mcp-tools.md) | 8 agent-access tools, including read-only Pack listing with setup per harness |
| [JSON contract](reference/json-contract.md) | `--json` envelope, exit codes, plan_ref flow, schema_version, stability tiers and the 0.x rule |
| [Settings](reference/settings.md) | Every configurable key |
| [Update All](reference/update-all.md) | Batch source checks, staged replacement and recovery |
| [Local Workflows CLI](reference/local-workflows.md) | Request detail, governed activation, private Packs and selected batches |
| [Authors and Duplicate Audit](reference/duplicate-audit.md) | Canonical author and source evidence; read-only exact duplicate candidates |
| [Skill bundle file reads](reference/skill-bundle-files.md) | Canonical readonly references/scripts/assets, modal tree, limits and rejection rules |

## How-To

[Upgrade Pitbox](how-to/upgrade.md): update the CLI and native plugins while keeping your workspace.

[Connect Hermes Agent](how-to/connect-hermes.md): share General agents Skills and configure local MCP access.

[Update Skills from their sources](how-to/use-the-local-ui.md#update-skills-from-their-sources): explicit network checks, reviewed batch updates, backups and session update badges in the local UI.

[Check workspace health](how-to/check-health.md): read-only doctor diagnostics, fix hints and offline contributor checks.

Open an existing workspace in the optional browser app: [Use the Local UI](how-to/use-the-local-ui.md). Select filtered Skills, review current activation findings, and inspect plain-language plans with Pack members.

[Edit a Skill](reference/edit.md): change bundle text or its Description, review the diff, scan and patch version, then optionally update installed agents.

Import supported skills.sh commands, follow action feedback, and install or export saved Packs: [UI actions and Packs](how-to/use-the-local-ui.md#action-feedback-and-packs).

| Page | Content |
|---|---|
| [Use the Local UI](how-to/use-the-local-ui.md) | Open the local app and review CLI action plans |
| [Install with an Agent](how-to/install-with-an-agent.md) | One paste-ready prompt; the agent shows every plan and asks before `--yes` |
| [Connect Your Agents](how-to/connect-agents.md) | Client-specific UI assistant, bounded server probe, local stdio and restricted container transport |
| [Connect Remote Agents](how-to/connect-remote-agents.md) | The stdio MCP server over SSH from a VPS or container, no port, no new code |
| [New Machine Setup](how-to/new-machine.md) | Clone the workspace repo, install the CLI, resync every Skill |
| [Sync Skills](how-to/sync-skills.md) | Interactive selection, full-bundle drift checks, and bounded, serialized resumable batches |
| [Publish a Pack](how-to/publish-a-pack.md) | Export with repository/license options and CLI eligibility, check drift, ingest pinned references |
| [Uninstall](how-to/uninstall.md) | Deactivate everything, remove the client entries and the workspace, remove the CLI |
| [Release to npm](how-to/release-to-npm.md) | Maintainer setup for the protected, tag-checked trusted publishing workflow |
| [Troubleshooting](how-to/troubleshoot.md) | Known issues + fixes |

## Product context

| Page | Content |
|---|---|
| [Layer Contract](../product/LAYER-CONTRACT.md) | L1 (product) vs L2 (instance) |
| [Feature Mapping](../product/FEATURE-MAPPING.md) | Every CLI route, MCP tool and UI view in one table |

---

### Navigation model (website-ready)

These pages have Nuxt Content frontmatter and use relative Markdown links:

```
docs/site/
├── getting-started/        ← onboarding (install, quickstart)
├── guide/                  ← concepts (core-concepts, lifecycle)
├── reference/              ← lookup (commands, mcp-tools, json-contract, settings)
└── how-to/                 ← tasks (connect-agents, troubleshoot)
```

For planned features, check [capabilities](capabilities.md) before relying on an example.

Harness plans and audit show one physical target for the five universal agents, plus Claude Code and additional readers. See [supported harnesses](reference/harnesses.md), [sync and group removal](how-to/sync-skills.md) and [settings](reference/settings.md). v0.1 uses copies and requires Node 22.20+.

- [Skills column filters, grouping and bundle reader](how-to/use-the-local-ui.md#browse-and-act).
- [Batch onboarding](getting-started/create-a-workspace.md#bring-installed-skills-into-the-workspace): init adoption choice and reviewed `adopt --all`.
- [MCP requests](reference/mcp-tools.md#security-model) preserve every target and require explicit removal targets. [Connect agents](how-to/connect-agents.md) explains Claude user scope and the `--project` option.
- [Compare copies](reference/diff.md): read-only workspace versus installation diff.
- [Review agent requests](how-to/review-agent-requests.md): proposal diff, scan and approval that applies files.
- [Choose install folders](./how-to/install-targets.md): install and remove selected Skills per target, or replace a changed copy after review.

- [Manage Skills in agents](how-to/use-the-local-ui.md#manage-skills-in-agents): check install folders for Skills or Pack members, then review removals and installs together.
- [First run](how-to/use-the-local-ui.md#first-run): bring existing installations in as staged Skills or choose Later.
Keep a reviewed installed copy as the workspace version, or remove existing staged copies per target, in the [local UI](how-to/use-the-local-ui.md).

- [Activate staged Skills while choosing agents, curate Pack members and export interactively](guide/user-flows.md#review-staged-skills-and-pack-members-in-one-dialog).
- [Recognize agent logos and short names, inspect folder information and review spaced dialog actions](guide/user-flows.md#app-layout).

File proposal approval applies the reviewed files to the workspace; approved lifecycle and sync requests have a separate action review. Linked target folders count once and are managed through their canonical target. See [install targets](how-to/install-targets.md) and [agent request review](how-to/review-agent-requests.md).

[Compare copies](reference/diff.md) checks one Skill at a time without writing the global audit snapshot; `pitbox harness audit --skill your-skill --json` provides the same scoped read.
