# Skills for one project only

Use this for "nur in diesem Projekt", "only here", "for this repo". Pitbox copies
eligible active Skills from the workspace into the project.

## Install

Run from the project folder (Pitbox uses its Git top level; `--project-dir <dir>` names another):

```sh
pitbox project install <name> --brief
pitbox project install --source <owner>/<repo> --brief
```

Preview, then apply with `--yes --expect <plan_ref>`. Claude Code reads `.claude/skills`; Codex, OpenCode, Pi and Grok Build read `.agents/skills`. Without `--target claude-code` or `--target agents`, the project's agent folders, `CLAUDE.md` or `AGENTS.md` decide.

Only Active Skills install. A new Skill or Source first goes through `pitbox add <source>` and `pitbox activate <name>` (or `activate --source <owner>/<repo>`), each a preview and an apply.

## Check

```sh
pitbox project status
```

Each copy has two fields: `state` (the copy: `current`, `differs`, `not-in-pitbox`, `invalid`) and `workspace_state` (the Skill in the workspace: `active`, `off`, `retired`, `removed`). Each row names the next command.

- `differs`: outdated or edited here. `pitbox project install <name> --replace` takes the workspace version; the old copy is backed up.
- `workspace_state: removed`: the workspace Skill is gone. Remove the copy as below, or keep it.

## Remove from the project

```sh
pitbox project remove <name>
```

A copy that differs, or whose workspace Skill was removed, needs `--force` after the user saw the preview. Pitbox backs it up and prints the restore command.

## Make a project Skill global

`pitbox add ./.claude/skills/<name>` (or the `.agents/skills` path from `project status`), then `pitbox activate <name>` and `pitbox sync <name> --target <agent>`.

Never copy Skill folders into a project by hand.
