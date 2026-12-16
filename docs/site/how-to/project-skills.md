---
title: Project Skills
description: Install reviewed Skills or a whole Source from your workspace into one project, check them and remove them again.
navigation:
  group: How-To
  order: 91
---

# Project Skills

Try a Skill in one project before you make it global. `pitbox project` copies a Skill you already reviewed in Pitbox into a project's Skill folder. Nothing is downloaded again, the security scan already ran, and global installs stay untouched.

| Agent | Project folder |
|---|---|
| Claude Code (`--target claude-code`) | `.claude/skills` |
| Codex, OpenCode, Pi, Grok Build (`--target agents`) | `.agents/skills` |

`codex`, `opencode`, `pi`, `cursor` and `grok-build` are accepted as `agents`, because they read `.agents/skills` in a project. Other targets, such as `hermes`, are refused with `unsupported-target`.

## Install a Skill or a whole Source into this project

Run the command from anywhere inside the project. Without `--yes` nothing is written. The project is the Git top level of the current folder or of `--project-dir <dir>`. Without a Git repository it is that folder itself, never a folder above your home folder. A worktree counts as its own project. The settings binding `PITBOX_PROJECT` does not choose the install folder.

```bash
pitbox project install docx --json
# replace PLAN_REF with the value printed above
pitbox project install docx --yes --expect PLAN_REF --json
```

- **Targets:** without `--target`, existing `.claude/skills` or `.agents/skills` folders decide. Otherwise `.claude/` or `CLAUDE.md` selects Claude Code, and `.agents/` or `AGENTS.md` selects `agents`. The preview says "detected". With none of them the command stops with `targets-required`; add `--target claude-code` or `--target agents`.
- **Only Active Skills install.** For a new Skill, bring it in first and activate it, then install it into the project:

  ```bash
  pitbox add anthropics/skills --skill docx
  pitbox activate docx
  pitbox project install docx --target claude-code
  ```

- **A whole Source** installs in one plan:

  ```bash
  pitbox add mattpocock/skills
  pitbox activate --source mattpocock/skills
  pitbox project install --source mattpocock/skills --target claude-code
  ```

- **A Bundle** installs as one folder with its nested Skills. A member alone is refused.

**What gets copied.** The copy contains the Skill's files without `skill.yaml`, because `skill.yaml` holds Pitbox provenance and possibly local paths. Build clutter (`node_modules`, `.git`, `__pycache__`, `*.pyc`) is left out too.

**Git.** Commit `.claude/skills` or `.agents/skills` to share the Skills with everyone who works on the project. That is the usual practice for project Skills. Pitbox never runs Git in your project. Anyone who publishes the project also publishes these Skills.

If the same Skill is also installed globally for that agent, the preview warns you that the agent sees both copies.

## Check whether project Skills are up to date

```bash
pitbox project status
```

Every folder in the two project Skill folders gets one of four states:

| State | Meaning | Next step |
|---|---|---|
| `current` | Same files as the workspace Skill | Nothing to do |
| `differs` | Outdated or edited in the project; Pitbox cannot tell which | `pitbox project install <name> --target <t> --replace` |
| `not-in-pitbox` | No workspace Skill has this name | `pitbox add <folder>` brings it into Pitbox with scan and review. After activation, `pitbox sync <name> --target <agent>` makes it global |
| `invalid` | A link, a file or a folder without `SKILL.md` | Inspect it yourself. Pitbox never changes it |

Text, JSON and brief output distinguish the project copy's content state from the workspace Skill's lifecycle. For example, `CURRENT ... (workspace OFF)` means the project still holds a matching copy. Use the printed `pitbox project remove` preview to review its removal.

`--replace` previews the added, changed and removed files and backs the old copy up under `registry/_backups`. Without `--replace`, a differing copy is skipped (`skip-differs`) and the command exits 1.

After you update a Skill in Pitbox, run `pitbox project status` in each project that uses it. Pitbox updates project copies one project at a time and keeps no list of projects.

## Remove a Skill from this project

```bash
pitbox project remove docx --json
```

- Pitbox deletes only copies that match the workspace Skill exactly.
- A copy that differs, or contains files Pitbox never writes, is skipped (`skip-differs`, exit 1). Review the preview, then use `--force`. The copy is backed up under `registry/_backups` first.
- For a project copy without a workspace Skill of that name, review removal with `--force`.
- The workspace Skill always stays. To delete it from the workspace and the agent folders too, see [Remove a Skill](remove-a-skill.md).

## Ask your agent

With the operator Skill installed, you can tell the agent "install docx only in this project" or "is docx here up to date?". It runs `pitbox project install` or `pitbox project status`, shows the preview, and applies only after you agree. It never copies Skill folders by hand.

## Safety

These checks run before anything is written:
- Use a local project outside the home folder itself, the Pitbox workspace and package, configured agent folders, and the home's `AppData` and `Library` folders.
- `pitbox project status --project-dir <dir>` can list legacy project copies under the home's `AppData` or `Library` folders. Save these project copies and remove them by hand. For global Skill folders, use [`pitbox harness audit`](../reference/commands.md) to inspect installations.
- Linked or junctioned Skill folders are refused.
- Skills whose High findings were never accepted are refused.

Each apply checks the reviewed plan again. If the Skill or the project copy changed after the preview, it stops with `plan-stale`.

## Limits

- No UI yet.
- No MCP request for project installs: agents use the CLI.
- Pitbox keeps no list of projects. Update a project by running `pitbox project status` there, then `project install <name> --replace`. Telling an outdated copy from one edited here is on the [roadmap](../roadmap.md).
- One install covers at most 500 Skills, and one Skill at most 64 MiB and 10,000 files (`scan-limit`).

## If it fails

See [Project install is refused](../reference/troubleshooting.md#project-install-is-refused) for `targets-required`, `project-dir-invalid`, `unsupported-target`, `unsafe-path`, `skip-differs` and `plan-stale`.

Related: [Sync Skills](sync-skills.md), [Install a whole Source](install-a-whole-source.md), [Install targets](install-targets.md), [Commands](../reference/commands.md), [Install with an agent](install-with-an-agent.md).
