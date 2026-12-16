---
title: Roadmap
description: The Pitbox v0.1 launch scope and plans for later releases.
navigation:
  group: Getting Started
  order: 60
---

# Roadmap

Now covers the v0.1 launch and the v0.1.1 patch. Next covers the release after v0.1.1. Later covers v0.2 and unscheduled later work. Exploring tracks ideas under investigation.

| Lane | Feature | Problem it addresses |
|---|---|---|
| Now (v0.1) | Reviewed imports and adoption | Inspect the import plan and scan before bringing new or installed Skills into the Inbox. |
| Now (v0.1) | One Inbox review grouped by Source | Activate and install a whole Source or single Skills in one reviewed pass. |
| Now (v0.1) | Remove Skills | Uninstall and delete Skills or a whole Source in one reviewed plan. |
| Now (v0.1) | Project Skills | Install reviewed Skills or a whole Source from your workspace into one project, check them and remove them (`pitbox project`). |
| Now (v0.1) | Five-agent installation | Sync reviewed Skills from one workspace to selected agent folders. |
| Now (v0.1) | Installation audit | Find copies that differ from the workspace and compare them before deciding what to keep. |
| Now (v0.1) | Skill discovery and requests | Search the registry and queue proposals or lifecycle requests, including installing a published Pack or whole Source, through eight MCP tools; `pitbox requests approve` applies them. |
| Now (v0.1) | Connect an agent | Get setup and connection checks for Claude Code, Codex and OpenCode in one view. |
| Now (v0.1) | Pitbox switch for a project | Make Pitbox tool calls refuse and keep its session reminders silent for a bound project. |
| Now (v0.1) | Source provenance | Trace Skills back to their recorded source in the local app. |
| Now (v0.1) | Pack export | Publish your own collection of Skills as a private or public GitHub repository that recipients can install with or without Pitbox. |
| Now (v0.1) | Restore backups (v0.1.1) | Put a removed or replaced Skill folder back with the command Pitbox printed. |
| Now (v0.1) | Workspace history (v0.1.1) | Get one Git commit per write in new workspaces. |
| Now (v0.1) | Interactive confirmation for High findings (v0.1.1) | Accepting risky Skills needs a confirmation on an interactive terminal, not a flag in a script. |
| Now (v0.1) | Read reviewed Skills without installing (v0.1.1) | Let a connected agent read a reviewed Skill from the registry when no loaded Skill fits. |
| Now (v0.1) | Inbox command (v0.1.1) | See Skills waiting in the Inbox and pending agent requests with their next commands in one view. |
| Next | Gemini CLI or Antigravity CLI extension | Use Pitbox from Google's coding agent CLI with the same guidance as Claude Code and Codex; Gemini CLI's own docs say Antigravity CLI replaced it (checked December 2026). |
| Next | Grok Build plugin | Use Pitbox from Grok Build with the same guidance as Claude Code and Codex. |
| Next | Skill Switch column | Turn Skills on or off from the Skills table. |
| Next | Source update badge | See when an update is available and start a reviewed update. |
| Next | Faster loading | Reduce the wait for a complete inventory. |
| Next | Prefix projection | Apply a prefix to installed Skill names to avoid collisions across Sources and Packs, with drift, update and uninstall proof. |
| Next | Pack commands over MCP | Rename, export and publish your Packs from an agent, each request applied by `pitbox requests approve`; asking stays read-only today. |
| Later | Local Pitbox service | One local process serves the app, the CLI and agents, with live updates instead of busy retries; the base for team spaces. |
| Later | Packs for your own collections | One concept for your own collections, next to author Bundles. |
| Later | Install mode per target | Choose per install folder whether Pitbox copies or links; v0.1 always copies. |
| Later | Project tracking | Tell an outdated project copy from one edited in the project, see which projects hold a Skill, and request project installs over MCP. |
| Later | Plugin awareness | See which Skills arrive through agent plugins, read-only. |
| Later | Pi and Grok Build Connect | Guide users through connecting Pitbox in these agents. |
| Later | Project inventory | Inspect Skills visible from a project. |
| Later | Settings UI | Review and edit Pitbox integration settings in the app. |
| Later | Skill selection benchmark | Measure how agents select Skills with native discovery, reminders, suggestions and explicit MCP calls. |
| Later | Suggestion pilot | Try optional Skill suggestions on one agent if benchmark results support it. |
| Later | Usage tracking | Record local Skill usage to help understand which Skills are used. |
| Later | Publish hosts beyond GitHub | Publish Packs from self-hosted GitLab or plain Git remotes behind the same reviewed plan. |
| Later | Verified host-side opt-out | Verify whether each agent can disable Pitbox at the host level for a project. |
| Later | Reproducible Pack installs | Keep track of the exact revisions used when installing a Pack. |
| Later | Conditional first-run automation | Consider a guided setup and a `pitbox bootstrap` command if user testing shows a need. |
| Exploring | Shared agent definitions | Reuse agent definitions across supported coding agents. |
| Exploring | MCP configuration sync | Reuse MCP server configuration across coding agents. |
| Exploring | Skill Lab | Evaluate Skill behavior in a separate add-on. |

Not planned: telemetry by default, accounts in the open-source tool, converting hooks between agents.

No delivery dates are promised. Future work depends on feedback and available maintenance time.

Describe a problem through the [feature vote form](https://github.com/elmokirk/pitbox/issues/new?template=feature_vote.yml). For failures, use a sanitized [bug report](https://github.com/elmokirk/pitbox/issues/new?template=bug_report.yml). Ask setup questions in [Discussions](https://github.com/elmokirk/pitbox/discussions).

Related: [Capabilities](capabilities.md), [New machine setup](how-to/new-machine.md), [Why Pitbox](guide/why-pitbox.md), [Publish a Pack](how-to/publish-a-pack.md).
