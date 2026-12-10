---
title: Why Pitbox
description: The problems Pitbox solves, who it is for, and when a simpler tool is enough.
navigation:
  group: Guide
  order: 0
---

# Why Pitbox

> Pitbox is for people managing reviewed Skills across coding agents. With one agent and a handful of Skills, `npx skills` may be enough.

## The problems

Agent Skills are folders with a `SKILL.md` that teach an agent a task. As your collection grows, keeping track of copies and sources takes more work:

- **Sprawl.** The same Skill sits in several agent folders, some copied, some linked, and none of them is clearly the original.
- **Silent rot.** Skills describe tools and conventions that keep changing. Nobody notices a Skill went stale until an agent gets something wrong.
- **Unclear provenance.** You cannot tell which source version an installed copy came from or whether it still matches your reviewed source.

Pitbox gives you one Git-versioned workspace as the source of truth, a security scan before sync, and an audit that reports where an installed copy no longer matches the source. It does not measure whether a Skill improves your agent's results; review those results yourself.

## Who it is for

- **Multi-agent power users.** You run two or more coding agents, your Skills are scattered, and you want one place that owns them.
- **Skill authors.** You curate a set of Skills and publish it as a repository that installs with `npx skills add`, without the recipient needing Pitbox.
- **Security-aware adopters.** You want to see what a Skill from the internet does, with file and line, before it reaches your agents.

## When you do not need it

One agent and a handful of Skills? [`npx skills`](https://github.com/vercel-labs/skills) installs and manages that fine (checked against v1.10.1 on 2026-12-04). Pitbox uses that installer underneath for Claude Code and General agents, so nothing is lost by starting small and adopting a workspace later. If you never install the same Skill twice or never wonder which copy is current, you do not need this tool.

## What you get instead

`npx skills` already installs into many agents, keeps one canonical copy with symlinks by default, shows skills.sh security audits for public GitHub repositories and provides `list`, `check`, `update` and `remove`. Pitbox is not needed just to install twice. Its focus is a reviewed canonical source in your Git repository, approvals bound to the current plan, and observed drift against that source. Other tools also offer central stores, GUIs and audits; see the [README comparison](../../../README.md#why-pitbox).

- Skill mutations show a [plan first](../reference/json-contract.md). Review it before terminal confirmation or `--yes`; use its plan reference where supported or required. Read commands may refresh generated reports, and `scan` records a local receipt without a confirmation step.
- A [security scan](./security-scan.md) on ingest, adopt, update and before sync, with an approval check for High findings on every activation and installation.
- A [installation audit](../reference/harnesses.md) that reports drift and extra copies per agent.
- [Pack export](../how-to/publish-a-pack.md) for publishing curated Skills as their own repository.

## Global ownership limit

Keep one authoritative workspace per global Skill set. v0.1 does not warn when another workspace manages the same Skill name in the same agent folder; a later sync can replace that installation. A disposable workspace is not an isolated agent home. See [sync scope and recovery](../how-to/sync-skills.md#one-workspace-owns-the-global-skill-set).

## Related pages

- [Core concepts](./core-concepts.md) for the registry model.
- [Installation](../getting-started/installation.md) for the setup commands.
- [The README](../../../README.md) for the product overview and first try.
