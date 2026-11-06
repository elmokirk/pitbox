---
title: Pitbox and Skills Studio
description: Compare the documented Skills Studio workflow with Pitbox's implemented local governance capabilities and current limits.
navigation:
  group: Guide
  order: 4
---

# Pitbox and OpenKnowledge Skills Studio

OpenKnowledge's [Skills Studio](https://openknowledge.ai/docs/features/skills) is an integrated place to write, discover and install Skills alongside a knowledge base. Pitbox is a local control plane for a governed Skill workspace and its installations. Both address real parts of multi-tool Skill management; basic shared instructions or symlink installation are not unique to Pitbox.

This comparison uses the official Skills Studio documentation, not a runtime evaluation of its implementation.

| Task | Skills Studio documents | Pitbox local implementation |
|---|---|---|
| Find and install | skills.sh catalog, full instructions/bundled-file preview, context cost, chosen destinations | Governed local registry search, full-text reader, author/source display, selected installation plan. A public catalog/context-cost view is not implemented. |
| Shared destinations | One source, symlinks by default, optional copies, preserve edits to forked copies | Registry source plus verified installation audit for copies/links, full-bundle drift and shared-target visibility. |
| Source updates | Review a diff, source-wide update, opt-in auto-update, pause on modified copy | CLI source checks, snapshots/recovery and explicit update plans. No background auto-update daemon. |
| Skill lifecycle | Instructions become available when installed; menus control location | Intake into `in-progress`, separate governed activation, global deactivation versus target removal, portability eligibility. |
| Agent control | MCP import/install plus content authoring, history and restore tools | Local MCP reads and proposal/request queue. Owner approval records a decision; execution is a separate CLI action. |
| Teams and projects | Private Git skill repository, per-person selection/update choice, Project/Global scope, editor history | Private local Packs referencing canonical Skills. Project-scope movement, collaborative editor history and identity-bound department RBAC are not implemented. |
| Quality evidence | The cited Skills Studio pages describe inspection and update behavior | Read-only exact-content duplicate candidates, text-overlap hints, dependency/validation checks. Static checks do not prove model trigger quality. |

## Where Pitbox has a meaningful different mechanism

Pitbox makes **intended and observed state separate artifacts**: preview names targets and shared paths; the receipt reports actual results and partial failures. Its explicit candidate/lifecycle model and CLI-governed request path suit users who want reviewable control of what an agent can use. That is a specific difference, not a claim that it is universally better or that Skills Studio cannot offer comparable controls elsewhere.

Skills Studio currently documents the more integrated authoring, Project/Global and team-distribution experience. Pitbox's new list-first frontend adopts familiar disclosure, destination indicators and contextual menus, without copying assets or presenting unsupported editor/Chat/Project actions as working features. The broader product roadmap stays intact.

Sources: [Find and install](https://openknowledge.ai/docs/features/skills/find-and-install), [Developer reference](https://openknowledge.ai/docs/features/skills/reference), [Team setup](https://openknowledge.ai/docs/features/skills/for-teams), [Team updates](https://openknowledge.ai/docs/features/skills/team-updates).

Related: [Core concepts](./core-concepts.md), [MCP tools](../reference/mcp-tools.md), [Local workflows](../reference/local-workflows.md).
