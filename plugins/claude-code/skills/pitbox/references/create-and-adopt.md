# Create a Skill, or register one that exists

## A new Skill

1. Write it where the agent reads Skills, for example `~/.claude/skills/<name>/SKILL.md` or `~/.agents/skills/<name>/SKILL.md`, with `name` and `description` in the frontmatter. The Skill works right away.
2. Register it, then apply the preview:

```sh
pitbox adopt <name> --activate --brief
```

Pitbox stores the Skill in the workspace as Active and leaves the installed folder as it is. A folder outside the agent folders: `pitbox adopt --path <dir> --activate`.

## Skills that are installed but not in Pitbox

- `pitbox adopt` lists them; it writes nothing.
- `pitbox adopt <name> --activate` registers one as Active.
- `pitbox adopt --all` stages all of them in the Inbox for review. Identical copies collapse to one; copies that differ are skipped with a hint to choose one.

## Change a Skill that Pitbox manages

- Edit the installed copy, then take the edit into the workspace: `pitbox update <name> --from <installed-folder>`. See `drift-and-update.md`.
- Or edit through Pitbox: `pitbox edit <name> --file <relative-path> --content-file <file>` previews the diff and the scan.

The version that gets replaced stays restorable; the output names how.

## Request mode (no shell)

Send a draft with `propose_skill` (files with `SKILL.md`). The owner reviews it; approving writes the files into the workspace. Check with `request_status`.

## Findings

`adopt --activate` refuses a Skill with a High finding. Follow `findings.md`.
