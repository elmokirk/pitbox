---
title: Capabilities
description: Find the Skills, search, audit, agent and sharing features available in Pitbox v0.1.
navigation:
  group: Getting Started
  order: 50
---

# Capabilities

Pitbox v0.1 manages a local collection of Agent Skills and their installed copies. Start with [installation](getting-started/installation.md) and [quickstart](getting-started/quickstart.md). The [feature map](../product/FEATURE-MAPPING.md) lists CLI, MCP and app support in detail.

## Find and check Skills

| Capability | What you do | Reference |
|---|---|---|
| BM25 search | Run `pitbox search <query> --k 5` to rank active Skills by name, description, labels and Library. BM25 is a word-based ranking method; it does not understand meaning or search every bundle file. | [Commands](reference/commands.md#search-and-description-audits) |
| Trigger and description audit | Run `pitbox trigger-audit` for overlapping descriptions, repeated text, findability hints and rewrite suggestions. These are text checks, not measured agent mistakes. | [Commands](reference/commands.md#search-and-description-audits) |
| Exact duplicate audit | Run `pitbox duplicate-audit` to inspect normalized content matches and shared sources before choosing what to keep. | [Authors and duplicate audit](reference/duplicate-audit.md) |
| Security scan | Review file and line findings before importing, updating or syncing. Activation and installation block unaccepted High findings. Strict sync also requires a current scan receipt. | [Security scan](guide/security-scan.md) |
| Installation audit | Run `pitbox harness audit` to compare installed copies with the workspace and locate drift. | [Installation states](guide/installation-states.md) |
| Compare copies | Run `pitbox diff` before keeping an installed edit or replacing it with workspace content. | [Compare copies](reference/diff.md) |

## Manage your collection

| Capability | What you do | Reference |
|---|---|---|
| Canonical source and lifecycle | Keep Skill files and manifests in Git. Review imports in **Inbox** (`skills/inbox/`), activate Skills, turn them Off or retire them. The registry is generated from those files. | [Core concepts](guide/core-concepts.md), [Skill lifecycle](guide/skill-lifecycle.md) |
| Import | Use `pitbox add` or `ingest-from` for repositories, skills.sh links, folders, ZIPs and .skill files. Review the import plan to put Skills in the Inbox. Add `--install` to include activation and installation in the same plan. | [Quickstart](getting-started/quickstart.md), [Import names](how-to/import-with-a-target-name.md) |
| To review | Open the Skills view filtered to Inbox. The count covers bundles you can activate. | [Core concepts](guide/core-concepts.md) |
| Bring installed Skills | Choose whole units and exact source copies through **Bring installed Skills…**, or use the CLI catalog and `adopt --all --sources`. | [Select installed sources](reference/adoption-selection.md) |
| Read and edit | Inspect bounded bundle files, review a text or description edit, then confirm its scan and patch version bump. | [Bundle files](reference/skill-bundle-files.md), [Edit a Skill](reference/edit.md) |
| Versions and update checks | Record Skill versions and source revisions, check GitHub updates explicitly, review diffs and retain recovery snapshots. Git stores committed source history. | [Update all](reference/update-all.md), [Change history](guide/change-history.md) |
| Tags | Reuse labels across one Skill or a reviewed selection. | [Organize Skills with tags](how-to/edit-tags.md) |
| Packs and Libraries | Save a private member list as a Pack; install a Library router and its members as a unit. | [Local workflows](reference/local-workflows.md), [Skill lifecycle](guide/skill-lifecycle.md) |
| Share a Pack | Export a reviewed standalone repository with pinned references and a Claude Code marketplace. Recipients do not need Pitbox. | [Publish a Pack](how-to/publish-a-pack.md) |
| Remove source | Remove verified agent copies, repair Pack membership, delete the chosen source folder and rebuild the registry. There is no remove command. | [Remove a Skill](how-to/remove-a-skill.md) |

## Install in agents

| Capability | What you do | Reference |
|---|---|---|
| Six supported agents | Sync copies for Claude Code, Codex, Cursor, GitHub Copilot, OpenCode and Pi. Five share General agents; available own folders are separate targets. v0.1 has global scope only. | [Supported agents](reference/harnesses.md) |
| Selected and resumable sync | Review names and destinations; inspect receipts and resume incomplete batches. | [Sync Skills](how-to/sync-skills.md) |
| Backup and recovery | Preserve copied installations before overwriting them, then inspect the receipt and recover deliberately. | [Install targets](how-to/install-targets.md) |
| Health checks | Check registry freshness, target access, MCP availability and local package health without repairing files. | [Check health](how-to/check-health.md) |

## Connect agents through MCP and plugins

MCP, the Model Context Protocol, lets agents call local tools. Pitbox's stdio server has eight tools for live registry reads, BM25 search, Skill detail, Pack listing, cached drift, lifecycle requests, proposals and request follow-up. It opens no network port. Proposal approval applies reviewed files. Lifecycle requests, including sync, require a separate action review after approval.

| Capability | What you do | Reference |
|---|---|---|
| Local MCP | Register Claude Code, Codex or OpenCode with `pitbox connect`; configure other clients manually. | [Connect agents](how-to/connect-agents.md), [MCP tools](reference/mcp-tools.md) |
| Project opt-out | Turn off Pitbox integration for a bound project. Its tools refuse calls and its session reminders stay silent. | [Turn Pitbox off for one project](how-to/turn-pitbox-off-for-one-project.md) |
| Agent requests | Review proposed files, answers and scan findings. Agents check decisions with `request_status`. | [Review agent requests](how-to/review-agent-requests.md) |
| Native plugins | Add registry reminders and discovery tools for Claude Code, Codex, Hermes, Pi or OpenCode. Installation routing through `pitbox add` is advisory. | [Install plugins](how-to/install-plugins.md) |
| Other agents and remote hosts | Use the Connect dialog's collapsed guidance for Hermes and SSH access from containers or a remote host. | [Connect Hermes](how-to/connect-hermes.md), [Remote agents](how-to/connect-remote-agents.md) |

## Optional local UI and installation

| Capability | What you do | Reference |
|---|---|---|
| Local browser app | Run `pitbox ui` to use Skills, Installations, Inbox and Packs with the same CLI plans. Archive drops show the filename and readable size before upload. Load failures stay visible beside healthy Skills. | [Use the local UI](how-to/use-the-local-ui.md), [Troubleshooting](how-to/troubleshoot.md) |
| JSON output | Read structured previews, errors, receipts and plan references for automation. | [JSON contract](reference/json-contract.md) |
| Installer | npm global install | [Installation](getting-started/installation.md) |
| Dependencies | The CLI has two direct runtime dependencies. Sync uses the pinned skills installer; the bundled UI contains additional third-party code. | [Installation requirements](getting-started/installation.md) |

## Planned work

Skill Lab is not part of Pitbox v0.1. It is a possible later add-on. A reproducible lockfile, broader inventory and team workspace import in the UI also remain planned. See the [roadmap](roadmap.md) for scope; existing Skill versions are not a lockfile guarantee.
