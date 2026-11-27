---
title: Remove a Skill
description: Remove reviewed agent copies and canonical Skill source, then rebuild and commit the workspace inventory.
navigation:
  group: How-To
  order: 90
---

# Remove a Skill from the workspace

Use this when you no longer want a governed Skill in your workspace. To keep its source and only stop installation, use [Skill lifecycle](../guide/skill-lifecycle.md) instead. There is no `pitbox remove` command; removal is the reviewed manual procedure below.

## 1. Review copies and Pack membership

Run `pitbox status`, `pitbox harness audit` and `pitbox pack list --json`. Note the Skill's existing source folder and every installed target before deleting anything. If it belongs to a Pack, remove that member through `pitbox pack update <pack> --members <remaining-members> --json`, then repeat with `--yes --expect PLAN_REF --json` after review. If the Skill is the only member, delete the unwanted Pack through its own reviewed `pitbox pack delete <pack>` flow. Pack membership is stored separately in private `registry/packs.yaml`; deleting a Skill folder does not remove those references. See [Local workflows](../reference/local-workflows.md#curate-local-packs).

For a Library, remove the whole governed root and its members as one unit. Review required dependencies and router references first. Do not delete a nested member independently without updating its Library and dependent Skills.

## 2. Remove installed copies

- **Active:** preview `pitbox deactivate your-skill --require-plan --json`, then repeat with `--expect PLAN_REF --yes --json`. This removes verified copies across declared targets and marks the Skill **Off** in its active folder.
- **Inbox, Off or Retired:** preview `pitbox deactivate your-skill --harness agents --require-plan --json`, then repeat with `--expect PLAN_REF --yes --json`. Repeat for every separate installed target, such as `--harness claude-code`. Target removal keeps lifecycle unchanged; activation is unnecessary. In the app, untick verified copies through **Manage in agents** and review removal.

Use each preview's own `data.plan_ref`. General agents is a shared target: use `agents` for the whole group. Changed, broken, invalid or legacy copies need inspection before removal; do not bypass a refusal. Run `pitbox harness audit` again and confirm the intended copies are gone. See [Uninstall](uninstall.md#step-1-remove-installed-copies-by-lifecycle) and [Install targets](install-targets.md).

## 3. Delete the source folder

Delete only the reviewed Skill folder, including its `skill.yaml` and `SKILL.md`. Lifecycle metadata can differ from the containing directory after retirement; inspect the existing location rather than constructing a new path from its status.

On PowerShell, substitute the actual existing workspace-relative folder, inspect the resolved target, then remove that folder:

```powershell
$skillFolder = Resolve-Path -LiteralPath './skills/active/meta/your-skill'
Get-Item -LiteralPath $skillFolder.Path
Remove-Item -LiteralPath $skillFolder.Path -Recurse
```

## 4. Validate, rebuild and commit

<!-- e2e:remove-refresh -->
```bash
pitbox validate
pitbox registry build --yes
```

If validation reports a required dependency on the removed Skill, repair that reference before rebuilding. Check `pitbox status`, `pitbox registry check` and Pack membership again. Review `git diff`, stage only the intended deletion and projections, then commit; substitute the removed folder:

```bash
git add -u -- skills/active/meta/your-skill registry/skills.yaml REPO_MAP.md
git commit -m "Remove your-skill"
```

Pack definitions are ignored by Git by default. Preserve any deliberate private Pack backup separately; never force-add all ignored files. Git history retains previously committed source, and removal does not erase instructions already loaded in an agent session.

## Related pages

- [Skill lifecycle](../guide/skill-lifecycle.md) to deactivate or retire without deleting source.
- [Uninstall](uninstall.md) to remove Pitbox itself.
- [Troubleshooting](troubleshoot.md) for validation and installation conflicts.
- [New machine setup](new-machine.md) for private Pack backups and machine-local state.
