# Install

## One Skill

```sh
pitbox add <owner>/<repo>/<skill> --install <agents> --yes --brief
```

This applies in one step when exactly one Skill resolves, the target is explicit, no name conflicts and the scan has no High or Medium finding. Otherwise nothing is written and `next` holds the preview command: show the plan, then apply with `--yes --expect <plan_ref>`.

A pasted `npx skills add <source> --skill <name>` becomes `pitbox add <source> --skill <name> --install <agents>`. A skills.sh link or GitHub URL works as `<source>` as given.

Agent targets, comma-separated without spaces:

| User says | Target |
|---|---|
| Claude Code | `claude-code` |
| Codex, or several agents at once | `agents` (the shared `~/.agents/skills`, read by Codex, OpenCode, Pi and Grok Build) |
| Only Pi, only OpenCode, only Grok Build | `pi`, `opencode`, `cursor` |

## A whole Source

```sh
pitbox add <owner>/<repo> --install <agents> --brief
```

The preview lists every Skill. Skills with High findings are marked `will_skip: scan-high`: the apply installs the others and leaves those in the Inbox. Name the skipped Skills once and follow `findings.md`. A Source with a thousand Skills can take minutes; use a long timeout, or stage it without `--install`.

## Already in the registry

Search first: `pitbox search <topic>`. An Active Skill installs with `pitbox sync <name> --target <agents>`; several with `pitbox sync-all --skills a,b --target <agents>`. A staged Skill (Inbox) needs `pitbox activate <name>` first. Each is a preview, then an apply.

## Use without installing

For an active Skill that passes the scan gate, `skill_detail {name, full: true}`
returns the whole `SKILL.md` and its `files`. Use `{name, file}` for one file.
Skills withheld by the scan gate return name and state only.

## Request mode (no shell)

`lifecycle_request` with `action: "sync"`, the Skill and `targets`, or `action: "install-source"` with `source: "<owner>/<repo>"` and `targets`. `pitbox requests approve <id>` applies the reviewed plan in one step. Check with `request_status`.

## Check

`pitbox harness audit` shows the Skill as in sync in each folder you named.
