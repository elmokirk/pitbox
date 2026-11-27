---
title: Pitbox documentation
description: Set up your workspace, manage Skills, connect agents and solve common problems.
navigation:
  group: Getting Started
  order: 0
---

# Pitbox documentation

Pitbox keeps your Agent Skills in one local, Git-versioned workspace. Review changes before installing them in your coding agents.

## Start here

- [Installation](getting-started/installation.md): install the CLI and check requirements.
- [Agent setup: start here](getting-started/agent-setup.md): let a coding agent help with setup while you approve changes.
- [Create a workspace](getting-started/create-a-workspace.md): choose a folder and bring in existing Skills.
- [Quickstart](getting-started/quickstart.md): add, review and install your first Skill.
- [Capabilities](capabilities.md): see what v0.1 can do, including search, audits and agent access.
- [Roadmap](roadmap.md): see what works now and what remains planned.

## Everyday tasks

- [Use the local UI](how-to/use-the-local-ui.md): refresh the Skill inventory, follow source checks, review an archive, or choose **Bring installed Skills…**. Open **To review** from the Inbox to find bundles you can activate.
- [Sync Skills](how-to/sync-skills.md): preview installations and resume an interrupted batch.
- [Choose install folders](how-to/install-targets.md): manage copies per agent and review backups.
- [Choose an import name and find its source](how-to/import-with-a-target-name.md): select one source unit and resolve name conflicts.
- [Organize Skills with tags](how-to/edit-tags.md): label one Skill or a selection.
- [Review agent requests](how-to/review-agent-requests.md): inspect proposed files and approve or deny them.
- [Publish a Pack](how-to/publish-a-pack.md): export a reviewed collection as a separate repository.
- [New machine setup](how-to/new-machine.md): clone your source and recreate machine-local state.
- [Upgrade Pitbox](how-to/upgrade.md): update the CLI and plugins.
- [Remove a Skill](how-to/remove-a-skill.md): remove installed copies and canonical source after review.
- [Uninstall Pitbox](how-to/uninstall.md): choose what to keep and remove client entries.

## Connect agents

- [How Pitbox works with agents](guide/how-pitbox-works-with-agents.md).
- [Install native plugins](how-to/install-plugins.md): connect Claude Code, Codex, Hermes, Pi or OpenCode and learn how advisory Pitbox add routing works.
- [Connect your agents](how-to/connect-agents.md): open the setup dialog, check the local server and verify the connection in your agent.
- [Connect Hermes](how-to/connect-hermes.md): use shared Skills and configure its MCP entry.
- [Connect remote agents](how-to/connect-remote-agents.md): reach the stdio server over SSH.

## Troubleshoot

- [Check workspace health](how-to/check-health.md): run read-only diagnostics.
- [Troubleshooting](how-to/troubleshoot.md): repair load failures, stale plans, import problems and installation drift.
- [Partial batch results and workspace error codes](reference/troubleshooting.md#partial-batch-results) explain how to confirm eligible Skills and resolve refused items, duplicate uploads or outdated layouts.

## Concepts

- [Why Pitbox](guide/why-pitbox.md): decide whether a workspace helps you.
- [Core concepts](guide/core-concepts.md): understand source files, the generated registry and agent copies.
- [One workspace or several](guide/workspaces.md): separate collections and choose the workspace each agent uses.
- [Skill lifecycle](guide/skill-lifecycle.md): activate an Inbox library or selection, turn active Skills Off, reactivate them or retire them.
- [Installation states](guide/installation-states.md): understand changed, missing and ungoverned copies.
- [Security scan](guide/security-scan.md): review findings and see how to accept them for an Inbox import.
- [Skill change history](guide/change-history.md): read versions, timestamps and client labels.
- [User flows](guide/user-flows.md): follow the app's review and confirmation steps.
- [Pitbox and Skills Studio](guide/pitbox-and-skills-studio.md): compare their documented approaches and limits.

## Reference

- [Commands](reference/commands.md): look up commands, flags, search and trigger audits.
- [JSON contract](reference/json-contract.md): read structured output and confirm a reviewed plan.
- [Supported agents and install folders](reference/harnesses.md): Six contract-tested global destinations, shared readers and integration limits.
- [MCP tools and search scope](reference/mcp-tools.md#search-scope-and-origin): eight tools for registry reads and reviewed agent requests, including source origins in search results. MCP is the Model Context Protocol used by agents to call local tools.
- [Settings](reference/settings.md): inspect global and project settings and see which layer controls each value.
- [Turn Pitbox off for one project](how-to/turn-pitbox-off-for-one-project.md): make Pitbox tools refuse calls and keep its reminders silent for a bound project.
- [Bring existing Skills into Pitbox](reference/adoption-selection.md#review-findings-before-adding-to-inbox): inspect the catalog and choose exact copies to adopt. Content classification ignores line endings and timestamps for conflicts.
- [Compare Skill copies](reference/diff.md): read file differences before replacing a copy.
- [Edit a Skill](reference/edit.md): review a text or description edit and its version bump.
- [Authors and duplicate audit](reference/duplicate-audit.md): review exact-content matches and source evidence.
- [Skill bundle files](reference/skill-bundle-files.md): inspect references, assets and scripts within read limits.
- [Source provenance](reference/source-provenance.md): see declared author, verified owner, Library, prefix and source date in Skills and the reader.
- [Update all](reference/update-all.md): check upstream versions, review updates and recover a snapshot.
- [Local workflows](reference/local-workflows.md): look up Packs, selected batches, requests and upload limits.

## Maintainers

- [Release to npm](how-to/release-to-npm.md): prepare and verify a release with explicit publication approval.

The [feature map](../product/FEATURE-MAPPING.md) lists CLI, MCP and app support. The [layer contract](../product/LAYER-CONTRACT.md) explains which product and workspace files may be shared.

Read [grouped scan findings](how-to/read-scan-findings.md): high by default, explicit hidden counts, severity and sort options.


**Bring installed Skills…** opens the searchable import table. Resolve differing copies where needed. Installed files stay untouched. Choose **Review selected Skills** to see the confirmation. Open **Review findings** and filter by Skill or severity. Select **Leave out** to remove a whole Skill from the selection. **Accept High findings** adds the reviewed Skills to the Inbox and records acceptance for those bytes. Activation is a separate action. The result offers **View Inbox** and **Import more**. If a copy changes during review, choose **Reload catalog** and review it again.
