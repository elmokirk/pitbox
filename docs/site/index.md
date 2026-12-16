---
title: Pitbox documentation
description: Set up your workspace, manage Skills, connect agents and solve common problems.
navigation:
  group: Getting Started
  order: 0
---

# Pitbox documentation

Pitbox keeps your Agent Skills in one local, Git-versioned workspace. Review changes before installing them in your coding agents. Before Pitbox deletes or replaces a Skill folder, it saves it and prints the restore command. Who approves a change, and what an agent with a shell can do, is in the trust model (`guide/trust-model.md`, under Concepts).

## Start here

- [Installation](getting-started/installation.md): install the CLI and check requirements.
- [Agent setup: start here](how-to/agent-setup.md): let a coding agent help with setup; the guide asks it to show each plan before applying.
- [Create a workspace](getting-started/create-a-workspace.md): choose a folder and bring in existing Skills.
- [Quickstart](getting-started/quickstart.md): add one Skill to one agent, compare it and undo the change.
- [Capabilities](capabilities.md): see what Pitbox can do, including search, audits and agent access.
- [Roadmap](roadmap.md): see what works now and what remains planned.

## Everyday tasks

- [Keep your Skill habits](guide/keep-your-skill-habits.md) to install, create and edit Skills from your agent with brief one-line output.
- [Use the local UI](how-to/use-the-local-ui.md) to customize the Skills table, check sources and read installation or update results. Open **Review N Skills** from the Inbox to activate new Skills by Source and install them in one pass. The flow is **Add a source**, **Activate N Skills**, **Review the risks** for High findings, then **Install in agents**.
- [Sync Skills](how-to/sync-skills.md): preview installations and resume an interrupted batch.
- [Choose install folders](how-to/install-targets.md): manage copies per agent and review backups.
- [Choose an import name and find its source](how-to/import-with-a-target-name.md): select one Skill and resolve name conflicts.
- [Organize Skills with tags](how-to/edit-tags.md): label one Skill or review a bulk tag change from a JSON file in any shell.
- [Review agent requests](how-to/review-agent-requests.md): inspect proposed files and approve or deny them.
- [Install a whole Source](how-to/install-a-whole-source.md): bring a whole Source (such as `owner/repo`) or a published Pack into your agents in one reviewed step with `pitbox add <owner>/<repo> --install <agent>`, including High findings you accept with an interactive confirmation in a terminal. A non-interactive run gets `owner-confirmation-required` and the command to run.
- [Publish a Pack](how-to/publish-a-pack.md): publish a reviewed collection as its own private (default) or public GitHub repository with `pitbox pack publish`.
- [New machine setup](how-to/new-machine.md): clone your source and recreate machine-local state.
- [Upgrade Pitbox](how-to/upgrade.md): update the CLI and plugins; the upgrade from 0.1.0 is one way.
- [Restore a backup](how-to/restore-a-backup.md): put a removed or replaced Skill folder back with the `pitbox restore` command Pitbox printed.
- [Installer updates and Pitbox sync](how-to/installer-updates.md): refresh Pitbox-managed Skills with `pitbox sync`, not with the installer's own update command.
- [Paths with non-ASCII characters](how-to/non-ascii-paths.md): a user folder named `Jörg`, and what the verified deletes and copies report.
- [Remove a Skill](how-to/remove-a-skill.md): `pitbox remove <name>` or `--source <owner/repo>` uninstalls managed copies, deletes the folder and updates Packs in one reviewed plan.
- [Project Skills](how-to/project-skills.md): `pitbox project install <name>` copies a reviewed Skill or a whole Source from the workspace into one project; `project status` checks it and `project remove` deletes the project copy.
- [Uninstall Pitbox](how-to/uninstall.md): choose what to keep and remove client entries.

## Connect agents

- [How Pitbox works with agents](guide/how-pitbox-works-with-agents.md).
- [Install native plugins](how-to/install-plugins.md): connect Claude Code, Codex, Hermes, Pi or OpenCode and learn how advisory Pitbox add routing works.
- [Connect your agents](how-to/connect-agents.md): open the setup dialog, check the local server and verify the connection in your agent.
- [Connect Hermes](how-to/connect-hermes.md): use shared Skills and configure its MCP entry.
- [Connect remote agents](how-to/connect-remote-agents.md): reach the stdio server over SSH.

## Troubleshoot

- [Check workspace health](how-to/check-health.md): run read-only diagnostics.
- [Troubleshooting](how-to/troubleshoot.md): recover workspace views and resolve stale plans, import problems and installation drift.
- [Partial batch results and workspace error codes](reference/troubleshooting.md#partial-batch-results) explain how to confirm eligible Skills and resolve refused items, duplicate uploads or outdated layouts.

## Concepts

- [Why Pitbox](guide/why-pitbox.md): decide whether a workspace helps you.
- [Core concepts](guide/core-concepts.md): understand source files, the generated registry and agent copies.
- [One workspace or several](guide/workspaces.md): separate collections and choose the workspace each agent uses.
- [Skill lifecycle](guide/skill-lifecycle.md): activate clean Inbox Skills, a whole Source or a selection, check the batch receipt, turn active Skills Off, reactivate them or retire them.
- [Installation states](guide/installation-states.md): understand changed, missing and ungoverned copies.
- [Security scan](guide/security-scan.md): review findings and see how to accept them for an Inbox import.
- [Trust model](guide/trust-model.md): who approves a change, the two modes, and what the interactive confirmation for High findings guards.
- [Workspace history](guide/workspace-history.md): the Git commit after each write, and when Pitbox commits nothing.
- [Skill change history](guide/change-history.md) explains versions, timestamps, client labels and the legacy metadata migration.
- [User flows](guide/user-flows.md): follow the app's review and confirmation steps.

## Reference

- [Commands](reference/commands.md): look up commands, flags, search during updates and trigger audits.
- [Inbox](reference/inbox.md): Inbox Skills grouped by Source and pending agent requests, each with its next command (`pitbox inbox`).
- [JSON contract](reference/json-contract.md): read structured output, choose output detail and confirm a reviewed plan.
- [Supported agents and install folders](reference/harnesses.md): Five contract-tested global destinations, shared readers and integration limits.
- [MCP tools and search scope](reference/mcp-tools.md#search-scope-and-origin): eight tools for registry reads and reviewed agent requests, including source origins in search results and `install-source` and `remove` requests applied with `pitbox requests approve`. MCP is the Model Context Protocol used by agents to call local tools.
- [Settings](reference/settings.md): inspect global and project settings and see which layer controls each value.
- [Turn Pitbox off for one project](how-to/turn-pitbox-off-for-one-project.md): make Pitbox tools refuse calls and keep its reminders silent for a bound project.
- [Bring existing Skills into Pitbox](reference/adoption-selection.md#review-findings-before-adding-to-inbox): inspect the catalog, choose exact copies to adopt and check each Skill in the import receipt. Content classification ignores line endings and timestamps for conflicts.
- [Compare Skill copies](reference/diff.md): read file differences before replacing a copy.
- [Edit a Skill](reference/edit.md): review a text or description edit and its version bump.
- [Authors and duplicate audit](reference/duplicate-audit.md): review exact-content matches and source evidence.
- [Skill bundle files](reference/skill-bundle-files.md): inspect references, assets and scripts within read limits.
- [Source provenance](reference/source-provenance.md): see the Source key, declared author, verified owner, Bundle, prefix and source date in Skills and the reader.
- [Update or activate a batch](how-to/update-or-activate-a-batch.md) to refresh Active installations, defer sync, activate clean Inbox Skills or activate and install a whole Source.
- [Update all](reference/update-all.md): check upstream versions, review updates and recover a snapshot.
- [Local workflows](reference/local-workflows.md): look up Packs, selected batches, requests and upload limits.
- [Operation status, progress and busy diagnostics](reference/operations.md)

## Maintainers

- [Release to npm](how-to/release-to-npm.md): prepare and verify a release with explicit publication approval.
- [Run the agent end-to-end check](how-to/run-agent-e2e.md) to verify native plugins with Claude Code and Codex before a release candidate.

The [feature map](../product/FEATURE-MAPPING.md) lists CLI, MCP and app support. The [layer contract](../product/LAYER-CONTRACT.md) explains which product and workspace files may be shared.

Read [grouped scan findings](how-to/read-scan-findings.md): high by default, explicit hidden counts, severity and sort options.


**Bring installed Skills…** opens the searchable import table. Resolve differing copies where needed. Installed files stay untouched. Choose **Review selected Skills** to see the confirmation. Open **Review findings** and filter by Skill or severity. Select **Leave out** to remove a whole Skill from the selection. **Accept High findings** adds the reviewed Skills to the Inbox and records acceptance for those bytes. Activation is a separate action. The result offers **View Inbox** and **Import more**. If a copy changes during review, choose **Reload catalog** and review it again.

[Follow and cancel workspace operations](guide/operation-center.md) in the local UI. Keep searching and reading Skills during a write, and see which operation is blocking write controls.
