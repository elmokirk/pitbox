---
title: Remove a Skill
description: Remove a Skill or a whole Source from the workspace with one reviewed plan that uninstalls managed copies, deletes the folder and updates Packs.
navigation:
  group: How-To
  order: 90
---

# Remove a Skill from the workspace

Use this when you no longer want a Skill in your workspace at all. To keep it and only stop using it, turn it off instead (see [Skill lifecycle](../guide/skill-lifecycle.md)). Never delete Skill folders by hand: `pitbox remove` checks what it deletes and keeps Packs and the registry consistent.

## 1. Preview the removal

Name one or more Skills, or a whole Source (the repository they were imported from):

```bash
pitbox remove your-skill
pitbox remove your-skill other-skill
pitbox remove --source owner/repo
```

The preview lists everything that goes away, in one plan:

- every **managed installed copy** (for example `your-skill -> claude-code`); an Active Skill is uninstalled and removed in the same plan, so you do not turn it off first;
- the **workspace folder** under `skills/`, shown relative to the workspace;
- every **Pack** that loses a member. The apply drops the member; a Pack left with no members stays and you get a `pack-empty` warning.

A Bundle member cannot be removed alone. The refusal names the Bundle root to remove instead, for example `pitbox remove bundle-root`.

## 2. Apply the reviewed plan

Copy the `plan_ref` from the preview (`data.plan_ref` in JSON, or the `Next:` line in text). With `--brief` the preview names what the apply touches, with agent names, for example `did: "Removes 4 Skills (alpha, beta, delta +1 more) from Claude Code, General agents; updates Pack kit"`, and `next` asks you to review, then apply with `--yes --expect PLAN_REF`:

```bash
pitbox remove your-skill --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

If anything changed after the preview (a folder, an installed copy or a Pack), the apply stops with `plan-stale` and changes nothing. Preview again. A run with several Skills or a whole Source writes a receipt; its ID is `data.run_id`, and each Skill reports `succeeded` or `failed` in `data.items`.

In the app, choose **Remove from workspace** in a Skill's row menu, on its detail page, or in the selection bar's **Actions** menu. The review dialog lists the same plan.

Over MCP alone (request mode), an agent cannot remove a Skill: it files `lifecycle_request` with `action: "remove"`, and `pitbox requests approve <id>` (or the Inbox) shows the removal plan and applies it in one step, with the same backups and restore lines. An agent with a shell (assist mode) can run `pitbox remove` itself; see the [trust model](../guide/trust-model.md).

## What Pitbox refuses

| Case | Code | What to do |
| --- | --- | --- |
| A copy in an agent folder differs from the workspace (you edited it there, or another tool put it there) | `unmanaged-copy` | Compare with `pitbox diff your-skill --target <id>`, keep what you need, move the copy out of the agent folder, then preview again. |
| The Skill folder contains a link or junction, or lies outside `skills/` | `unsafe-path` | Remove the link after review, then preview again. |
| You named a bundle member | `bundle-member` | Remove the bundle root named in the hint. |
| Another Skill requires it (a `dependencies` entry without `optional: true`) | `required-by` | Preview the command the hint prints, which removes the Skill together with every Skill that requires it, or remove those first, or edit their `skill.yaml` so they no longer require it. |

Pitbox deletes only the workspace folder under `skills/` and the agent copies it can prove are its own, each after a backup. It never touches copies it cannot prove are its own. See [Troubleshooting](../reference/troubleshooting.md#removing-a-skill-is-refused-unmanaged-copy-unsafe-path-bundle-member-required-by).

## 3. Check the result

The apply refreshes `registry/skills.yaml` and `REPO_MAP.md`. If the result warns that the registry was not refreshed, run:

<!-- e2e:remove-refresh -->
```bash
pitbox validate
pitbox registry build --yes
```

Before the delete, `remove` saved each folder and printed one `pitbox restore` preview command per folder. Run the command for the folder, then run the `Next:` line it prints to restore the files. See [Restore a backup](./restore-a-backup.md). With [workspace history](../guide/workspace-history.md) on, the removal is already one commit, and the output names an earlier commit that holds the folder byte for byte. `--keep-installed` removes only the workspace Skill and keeps the agent copies; project copies may remain either way. Removing a Skill does not erase instructions already loaded in a running agent session.

## Related pages

- [Skill lifecycle](../guide/skill-lifecycle.md) to turn a Skill off without deleting it.
- [Command reference](../reference/commands.md) for every `remove` option.
- [Local workflows](../reference/local-workflows.md#curate-local-packs) for Packs.
- [Uninstall](uninstall.md) to remove Pitbox itself.
