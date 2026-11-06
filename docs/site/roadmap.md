---
title: Roadmap
description: What ships now, what comes next, and what is planned later, with the problem each feature solves.
navigation:
  group: Getting Started
  order: 9
---

# Roadmap

Lanes, not dates. **Now** ships in the current release. **Next** is what gets built first, at most three items. **Later** is planned but not scheduled. **Exploring** is a direction, open to change. Pitbox has one maintainer, so an item moves into Next when users ask for it: two or more user tests hit the problem, or three or more votes or issues name it.

Use the [feature vote form](https://github.com/elmokirk/pitbox/issues/new?template=feature_vote.yml) to describe a problem or support a roadmap item. For failures, use the [bug report](https://github.com/elmokirk/pitbox/issues/new?template=bug_report.yml) with sanitized `pitbox doctor --json` output; its optional harness-path field covers changed Skills folders. Ask setup questions in [Discussions](https://github.com/elmokirk/pitbox/discussions). Security reports go privately through the repository's Security tab.

Pitbox v0.1 is for multi-harness power users, Skill authors who publish Packs, and security-aware adopters. One agent with a handful of Skills needs no workspace; [why Pitbox](guide/why-pitbox.md) says when the tool starts to pay off.

| Lane | Feature | Problem it solves |
|---|---|---|
| Now (v0.1) | Sync to Claude Code, GitHub Copilot, Codex, Cursor, OpenCode and Pi | Every agent keeps its own Skills folder; you copy by hand and they drift apart |
| Now (v0.1) | Security scan on ingest, adopt, update and before sync | A Skill from the internet can hide shell commands, network calls or prompt injection; you see the findings before it reaches your agents |
| Now (v0.1) | Adopt installed Skills | Skills you already have are scattered across harness folders; `pitbox adopt` lists them and stages each one for review |
| Now (v0.1) | Harness audit | See what each harness really holds and which copies drifted from your workspace |
| Now (v0.1) | Pack export | Publish a curated mix of Skills as its own repo that installs with `npx skills add` or as a Claude Code plugin marketplace |
| Now (v0.1) | MCP server with a human-approved request queue | Your agents can search Skills and propose changes; nothing changes until you approve |
| Now (v0.1) | Local web UI (opt-in) | Activate, deactivate, sync and audit in a browser instead of a terminal, with the same reviewed plans |
| Next | Guided first run | One pass from "Skills scattered everywhere" to "my Skills in one workspace": keep, replace with a backup, or ignore each conflicting copy, then confirm one plan |
| Next | Small fixes from early feedback | Clearer install paths after sync, a plan for every metadata change, better hints in `init`, `doctor` and the UI |
| Next | Project scope, read-only | See Skills in a project's `.agents/skills` and `.claude/skills` and which one shadows your global copy |
| Next | Windows-friendly apply commands | On Windows a plan withholds its ready-to-run apply command when the arguments cannot be quoted safely for PowerShell, cmd.exe and Git Bash at once; today you fall back to the JSON preview |
| Later | Per-launch UI session token | The UI already rejects foreign hosts, cross-site requests and foreign origins on writes; a token would additionally guard against other local processes |
| Later | Per-Skill selection in batch updates | Choose exactly which checked updates to apply |
| Later | Faster first sync: avoid the npx start of the pinned `skills` installer | The first sync waits while npx downloads the pinned installer; a bundled or cached installer removes that wait |
| Later | Request tools (`request_status`, `lifecycle_request`) in the Pi and OpenCode plugins | Agents on Pi and OpenCode can search already; they still cannot check request decisions or file lifecycle requests without MCP |
| Later | Lockfile and versions | The same Pack installs the same bytes on every machine; updates show what changed since you approved |
| Later | Scan diff view | See findings added since your last approval, a UI scan badge, and a findings gate for Pack publication |
| Later | New machine in one command | Clone your workspace, check it and sync every harness with `pitbox bootstrap <repo>` |
| Later | Inventory | See which harness has which Skills, agents, plugins, hooks and MCP servers |
| Later | More harnesses | Gemini CLI, Antigravity, Cline and Hermes; sync into a project folder, not only globally |
| Later | UI Pack publication and more MCP clients | Publish a Pack from its page; connect Cursor and Copilot; start MCP through a CLI subcommand |
| Later | Native linking and sync undo | Install without the `npx skills` round trip; undo one sync using its receipt |
| Later | Libraries and Packs converge | Curate one collection concept instead of two |
| Later | Agents reach for Pitbox by default | The plugin reminds your agent to install through Pitbox, but it cannot stop an agent that installs a Skill another way; native linking is the prerequisite |
| Later | One set of questions everywhere | The same open decision reaches you differently depending on whether you are in the CLI, the UI or an agent conversation |
| Exploring | Agents across harnesses | Keep agents once as Markdown and switch them on per harness and scope |
| Exploring | MCP server sync | Define an MCP server once, write it into every harness, secrets only as `${VAR}` references |
| Exploring | Workflows, Skill Lab as an add-on, central plugin install, Pack rollout, team features | Open to feedback |

Not planned: telemetry by default, accounts in the open-source tool, converting hooks between harnesses. Bidirectional sync is a future option, not built now.

Related: [Why Pitbox](guide/why-pitbox.md), [Security scan](guide/security-scan.md), and [Publish a Pack](how-to/publish-a-pack.md).
