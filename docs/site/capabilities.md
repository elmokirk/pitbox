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
| BM25 search | Run `pitbox search <query> --k 5` to rank active Skills by name, description, labels and Bundle name. BM25 is a word-based ranking method; it does not understand meaning or search every bundle file. | [Commands](reference/commands.md#search-and-description-audits) |
| Trigger and description audit | Run `pitbox trigger-audit` for overlapping descriptions, repeated text, findability hints and rewrite suggestions. These are text checks, not measured agent mistakes. | [Commands](reference/commands.md#search-and-description-audits) |
| Exact duplicate audit | Run `pitbox duplicate-audit` to inspect normalized content matches and shared sources before choosing what to keep. | [Authors and duplicate audit](reference/duplicate-audit.md) |
| Security scan | Review file and line findings before importing, updating or syncing. Activation and installation block unaccepted High findings. Strict sync also requires a current scan receipt. | [Security scan](guide/security-scan.md) |
| Installation audit | Run `pitbox harness audit` to compare installed copies with the workspace and locate drift. | [Installation states](guide/installation-states.md) |
| Compare copies | Run `pitbox diff` before keeping an installed edit or replacing it with workspace content. | [Compare copies](reference/diff.md) |

## Manage your collection

| Capability | What you do | Reference |
|---|---|---|
| Canonical source and lifecycle | Keep Skill files and manifests in Git. Review imports in **Inbox** (`skills/inbox/`), activate Skills, turn them Off or retire them. The registry is generated from those files. | [Core concepts](guide/core-concepts.md), [Skill lifecycle](guide/skill-lifecycle.md) |
| Batch activation | Review a selection, one Source with `pitbox activate --source <owner/repo>`, or eligible Inbox Skills with `pitbox activate --clean-inbox --json`. Read one receipt with an outcome for each Skill. High findings need `--accept-findings` on named Skills. | [Skill lifecycle](guide/skill-lifecycle.md#activate-a-source-or-selection) |
| Import | Use `pitbox add` or `ingest-from` for repositories, skills.sh links, folders, ZIPs and .skill files, or **Add a source** in the app. Every Skill lands in the Inbox on its own, with its Source. Review the import plan to put Skills in the Inbox. Add `--install` to include activation and installation in the same plan. |
| Install a whole Source | `pitbox add <owner>/<repo> --install <agent>` stages, activates and installs every Skill of a Source (or a published Pack) in one reviewed plan. High findings are skipped unless you review them and add `--accept-findings`. Accepting them needs an interactive confirmation by default. | [Install a whole Source](how-to/install-a-whole-source.md) | [Quickstart](getting-started/quickstart.md), [Import names](how-to/import-with-a-target-name.md) |
| Review N Skills | Open the Inbox review grouped by Source, with every Inbox Skill preselected (one checkbox per Source, expand to deselect), then **Activate N Skills**, **Review the risks** for High findings and **Install in agents** in one pass. | [Use the local UI](how-to/use-the-local-ui.md#review-new-skills-in-the-inbox) |
| Bring installed Skills | Choose whole units and exact source copies through **Bring installed Skills…**, or use the CLI catalog and `adopt --all --sources`. | [Select installed sources](reference/adoption-selection.md) |
| Read and edit | Inspect bounded bundle files, review a text or description edit, then confirm its scan and patch version bump. | [Bundle files](reference/skill-bundle-files.md), [Edit a Skill](reference/edit.md) |
| Versions and update checks | Record Skill versions and source revisions, check GitHub updates explicitly, review diffs and retain recovery snapshots. Git stores committed source history. | [Update all](reference/update-all.md), [Change history](guide/change-history.md) |
| Tags | Reuse labels across one Skill or a reviewed selection. Preview bulk tag edits from a JSON file in any shell. | [Organize Skills with tags](how-to/edit-tags.md) |
| Sources, Bundles and Packs | Every import records its Source; `activate --source`, `sync-all --source` and `remove --source` act on one Source. A Bundle (a Skill with nested Skills) moves as one block. A Pack is your own named collection from any Sources. | [Local workflows](reference/local-workflows.md), [Skill lifecycle](guide/skill-lifecycle.md) |
| Share a Pack | `pitbox pack publish <name> --repo <owner>/<name>` exports a reviewed repository with pinned references and a Claude Code marketplace and pushes it to a private GitHub repository (`--public` only on request); `pack export` writes the folder only. Recipients install it with `pitbox add <owner>/<name>` or without Pitbox. | [Publish a Pack](how-to/publish-a-pack.md) |
| Remove Skills or a Source | `pitbox remove <name...>` or `--source <owner/repo>`: one reviewed plan uninstalls managed agent copies, deletes the workspace folder, updates Packs and refreshes the registry. Also in the app, and as an MCP `lifecycle_request` that `pitbox requests approve` applies. | [Remove a Skill](how-to/remove-a-skill.md) |
| Project Skills | `pitbox project install <name...>` or `--source <owner/repo>` copies reviewed Active Skills into the current project (`.claude/skills`, `.agents/skills`); `project status` and `project remove` check and delete project copies. CLI and operator Skill; no UI yet. | [Project Skills](how-to/project-skills.md) |

## Install in agents

| Capability | What you do | Reference |
|---|---|---|
| Five supported agents | Install copies for Claude Code, Codex, Grok Build, OpenCode and Pi. Four share General agents; available own folders are separate targets. `sync` is global; `pitbox project install` copies into one project. | [Supported agents](reference/harnesses.md) |
| Selected and resumable install | Review names and destinations (`sync-all --skills` or `--source`); inspect receipts and resume incomplete batches. | [Sync Skills](how-to/sync-skills.md) |
| Backup and recovery | Preserve copied installations before overwriting them, then inspect the receipt and recover deliberately. | [Install targets](how-to/install-targets.md) |
| Health checks | Check registry freshness, target access, MCP availability and local package health without repairing files. | [Check health](how-to/check-health.md) |

## Connect agents through MCP and plugins

MCP, the Model Context Protocol, lets agents call local tools. Pitbox's stdio server has eight tools for live registry reads, BM25 search, Skill detail, Pack listing, cached drift, lifecycle requests, proposals and request follow-up. It opens no network port. Proposal approval applies reviewed files. Approving a lifecycle request, including sync and remove, shows its plan and applies it in the same step. An `install-source` request (install a published Pack or a GitHub Source) runs the reviewed `add --install` plan when it is approved; accepting High findings needs an interactive confirmation.

| Capability | What you do | Reference |
|---|---|---|
| Local MCP | Register Claude Code, Codex or OpenCode with `pitbox connect`; configure other clients manually. | [Connect agents](how-to/connect-agents.md), [MCP tools](reference/mcp-tools.md) |
| Project opt-out | Turn off Pitbox integration for a bound project. Its tools refuse calls and its session reminders stay silent. | [Turn Pitbox off for one project](how-to/turn-pitbox-off-for-one-project.md) |
| Agent requests | Review proposed files, answers and scan findings, or approve an `install-source` request. Agents check decisions with `request_status`. | [Review agent requests](how-to/review-agent-requests.md) |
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

Skill Lab is not part of Pitbox v0.1. It is a possible later add-on. A reproducible lockfile, broader inventory and team workspace import in the UI also remain planned. Member name prefixes for imported Sources and Pack rename, export and publish over MCP are planned after v0.1.1; hosts other than GitHub for `pack publish` come later. The MCP tools read Packs (`pack_list`) and request `install-source`; they do not change Packs. See the [trust model](guide/trust-model.md) for request mode and assist mode. See the [roadmap](roadmap.md) for scope; existing Skill versions are not a lockfile guarantee.
