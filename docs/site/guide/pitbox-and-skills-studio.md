---
title: Pitbox and Skills Studio
description: Compare the documented Skills Studio workflow with Pitbox's implemented local governance capabilities and current limits.
navigation:
  group: Guide
  order: 70
---

# Pitbox and OpenKnowledge Skills Studio

OpenKnowledge's [Skills Studio](https://openknowledge.ai/docs/features/skills) lets you write, discover and install Skills alongside a knowledge base. Pitbox keeps reviewed source in a local Git workspace and audits its installed copies. Both help manage Skills across agents.

This comparison uses the official Skills Studio documentation ([Skills](https://openknowledge.ai/docs/features/skills), [Find and install](https://openknowledge.ai/docs/features/skills/find-and-install)), checked on 2026-12-04. The documentation shows no product version. It is not a runtime evaluation of its implementation.

| Task | Skills Studio documents | Pitbox local implementation |
|---|---|---|
| Find and install | skills.sh catalog, bundled-file preview, context cost, chosen destinations | Local BM25 search over metadata, bounded bundle reader, author/source display and reviewed installation plans. No public catalog or context-cost view. |
| Shared destinations | One source per Skill; installed locations link to it, with a copy where symlinks are not allowed (for example Windows without Developer Mode); an adapted Skill stays adapted | Registry source plus verified installation audit for copies/links, full-bundle drift and shared-target visibility. |
| Source updates | Each person chooses which Skills they want and how updates arrive | CLI source checks, snapshots/recovery and explicit update plans. No background auto-update daemon. |
| Skill lifecycle | Instructions become available when installed; menus control location | Intake into `inbox`, separate governed activation, global deactivation versus target removal, portability eligibility. |
| Agent control | MCP tools listed in its developer reference | Local MCP reads and proposal/request queue. Proposal approval applies reviewed, scanned files: new Skills go to Inbox. Existing Skills keep their lifecycle and installed copies stay unchanged. High findings block unless reviewed with `--allow-findings <reason>`. Lifecycle and sync approval records a decision only; review and run the action separately. See [Review agent requests](../how-to/review-agent-requests.md). |
| Teams and projects | Git Skill repository, individual selections and updates, Project/Global scope | Clone a shared workspace Git repository or share selected Skills through a Pack. Project installs exist (`pitbox project`); project tracking and team workspace import in the app remain planned. There are no shared server access roles. |
| Quality evidence | The cited Skills Studio pages describe inspection and update behavior | Read-only exact-content duplicate candidates, text-overlap hints, dependency/validation checks. Static checks do not prove model trigger quality. |

## Where Pitbox has a meaningful different mechanism

Pitbox separates intended changes from observed results. A preview names targets and shared paths; the receipt reports completed actions and failures. The lifecycle and request queue let you review source before activating or installing it. Static scans, duplicate checks and trigger audits do not measure whether a Skill improves an agent's results. Skill Lab is not included in v0.1.

Choose based on your workflow. Skills Studio documents integrated authoring and project/global installation. Pitbox provides a separate reviewed workspace, explicit plans and installation audits. Check [current capabilities](../capabilities.md) and the [roadmap](../roadmap.md) before relying on a future feature.

Sources: [Find and install](https://openknowledge.ai/docs/features/skills/find-and-install), [Developer reference](https://openknowledge.ai/docs/features/skills/reference), [Team setup](https://openknowledge.ai/docs/features/skills/for-teams), [Team updates](https://openknowledge.ai/docs/features/skills/team-updates).

Related: [Core concepts](./core-concepts.md), [MCP tools](../reference/mcp-tools.md), [Local workflows](../reference/local-workflows.md).
