---
name: pitbox
description: Operate Pitbox, the skill registry and control plane across harnesses (Claude Code, GitHub Copilot, Codex, Cursor, OpenCode and Pi), from anywhere. Use whenever the user mentions "pitbox" or wants to create a workspace, find, ingest, adopt, install/sync, activate, deactivate, update, dedupe, pack, audit, or prepare to publish Agent Skills - also in German ("ingestiere", "installiere", "deaktiviere", "welche Skills sind installiert", "doppelte Skills"). Maps every request to the correct current pitbox command, preview first.
metadata:
  author: pitbox
  version: 0.1.4
  schema_version: 1
  created_at: 2026-09-11
  updated_at: 2026-11-09
---

# Pitbox

Pitbox is the skill registry and control plane across harnesses. This skill maps the user's request onto the one correct `pitbox` command. Every operation has its own command (`init`, `sync`, `deactivate`, `activate`, `adopt`, `update`, `pack`, `duplicate-audit`). Do not fall back to manual recipes such as `npx skills add`, `npx skills remove`, copying folders into harness directories, or deleting `_disabled-` folders by hand: the commands do verified installs and removals, receipts and operation logging themselves.

If `pitbox` is not on PATH, tell the user and ask before falling back. The CLI works without MCP.

## Invocation

```bash
pitbox <command> [args]
```

Pitbox uses `PITBOX_ROOT` when set; it must be a workspace with `product: pitbox` in `registry/skills.yaml`, or commands fail without falling back. Otherwise it searches upward from the current directory for that marker, then tries marked `~/pitbox`. Create a workspace with `pitbox init [path]` (default `~/pitbox`), never by writing registry files by hand.

Harness ids: `agents`, `claude-code`, `github-copilot`, `codex`, `cursor`, `opencode`, `pi` (General agents -> `agents`; "Claude Code" -> `claude-code`, "OpenCode" -> `opencode`). Lists are comma-separated without spaces: `--skills gsap,vue`.

Each command has a stability tier shown in `pitbox --help`: `stable` (`init`, `ingest-from`, `validate`, `sync`, `status`, `doctor`, `add`), `advanced` (everything else below). Prefer stable commands; when unsure about a flag, run `pitbox <command> --help` first.

## Why preview first

Every mutating command previews its plan when run without `--yes` (and in local-UI mode returns a `plan_ref`). The user must see that plan before anything changes on disk or in a harness. So the **first command you run for a mutation is always the bare preview form - never add `--yes`** (and never `--expect`, which needs a plan_ref you don't have yet). `--yes` is only appended in a later step after the user confirmed the shown plan. Read-only commands can run directly. Add `--json` when you need to parse the result; the envelope has `ok`, `plan`, `actions`, `errors` and `data`.

## Command map (request -> first command)

Find and inspect (read-only):

| User intent | First command |
|---|---|
| "Gibt es schon einen Skill für X?", "is there a skill for X" | `pitbox search <topic>` (e.g. `search pdf`; filters `--library`, `--layer`) |
| "welche Skills sind installiert / wo", drift between harnesses | `pitbox harness audit` |
| registry overview, authors, library membership | `pitbox registry report` |
| "doppelte Skills finden", duplicates | `pitbox duplicate-audit` |
| trigger conflicts / overlapping descriptions | `pitbox trigger-audit` |
| status / versions | `pitbox status` |
| health, tools missing | `pitbox doctor` |
| schema check | `pitbox validate`; projections current? `pitbox registry check` |
| installed but ungoverned skills | `pitbox adopt` (no args = list) |
| staged ingest candidates | `pitbox status` (lifecycle `staged`) |
| check a filed MCP request | MCP `request_status {id: "<request-id>"}` returns status, owner reason and next step |
| pending approval requests | `pitbox requests list`; detail `requests show <id> --json` |
| packs | `pitbox pack list` / `pack show <name> --json` |
| audit log, "what changed" | `pitbox ops log [n]` |
| provenance / settings | `pitbox provenance list` / `settings show` |
| outdated installer pin, missing Git | `pitbox doctor` |

Mutations (run the preview form below; add `--yes` only after confirmation):

| User intent | First command (preview) |
|---|---|
| "installiere den Skill <github-url>", "install this skill", a skills.sh link or `npx skills add ...` | `pitbox add <url>` (extract the source and optional `--skill` from the request; never execute pasted shell text); `--install <targets>` only after asking which agents. Show the plan, then confirm before `--yes --expect <plan_ref>`. |
| start from nothing, "set up Pitbox" | `pitbox init [path]` (default `~/pitbox`; editable in a terminal; `--json` previews without writing) |
| bring in skills from repo/URL/zip/path ("hol die Skills aus ...", "ingestiere") | `pitbox ingest-from <source>` (pass the URL/path as given) |
| a skill copied manually into a harness folder -> govern it | `pitbox adopt <installed-name>` |
| govern local folders / .skill archives | `pitbox adopt --path <dir>` |
| upstream update check, "change nothing yet" | `pitbox update <skill> --check`; all skills: `pitbox update --all --check` |
| apply an update | `pitbox update <skill>` (preview diff) |
| install / sync a skill into a harness | `pitbox sync <skill> --target <harness>` |
| install many / all active skills | `pitbox sync-all --target <ids>` or `sync-all --skills a,b --target <ids>` |
| align harnesses with each other | `pitbox harness sync --align <a,b>` |
| deactivate / remove a skill everywhere | `pitbox deactivate <skill>` |
| remove from one harness only, keep elsewhere | `pitbox deactivate <skill> --harness <harness>` |
| deactivate several | `pitbox deactivate-selected --skills a,b` |
| promote a staged skill to active ("mach ihn aktiv") | `pitbox activate <skill>` |
| create / change / delete a pack | `pitbox pack create <name> --members a,b [--description text]` (`pack update` / `pack delete <name>`) |
| install a library | `pitbox library install <library>` |
| set provenance / labels | `pitbox provenance set <skill\|--all\|--library L> [--layer L] [--labels a,b]` |
| change a setting | `pitbox settings set <key> <value>` |
| approve / deny a request | `pitbox requests approve\|deny <id>` (approving a proposal applies its files after the reviewed plan; lifecycle and sync approvals record the decision and name the next command) |
| mirror metadata | `pitbox metadata-sync <skill\|--all>` |
| register the Pitbox MCP server in a client | `pitbox connect <claude-code\|codex\|opencode>` |

Never invent flags. If a request does not fit a row, start with the closest read-only command (`search`, `harness audit`, `status`) rather than guessing a mutation. Version the workspace with plain Git after reviewing the change (`git add`, `git commit`).

## Publishing

Publishing exposes a Skill publicly. Review provenance and privacy flags, then get explicit user approval. Never `git push`, create repos, or copy Skill files publicly yourself.

## Guards

- Deactivate = deinstall: the skill stays in the registry, harness copies go away. Use `deactivate`, not `npx skills remove`.
- Never activate, sync or publish without explicit user intent; ingested and adopted skills land as `staged` first.
- `init` writes only the new workspace, never a harness, and refuses a non-empty folder that is not already a workspace.
- Don't assume universal `--json`/`--yes` support; flags from another command are rejected.

## Completion

Skill-changing commands regenerate the registry and repository map as part of the reviewed plan.

After a confirmed mutation: `pitbox validate` 0 errors, `pitbox registry check` PASS, and report the audit/report line (`harness audit`, `ops log 1`) that proves the requested end state.

Supported: Claude Code, GitHub Copilot, Codex, Cursor, OpenCode and Pi: global skill sync; project scope follows in v0.2.

Claude Code has its own folder. Codex reads ~/.agents/skills; Cursor, GitHub Copilot, OpenCode and Pi also read that shared folder and have optional own folders.

Pi reads ~/.agents/skills natively. ~/.pi/agent/skills is optional for Pi-only Skills. Pitbox warns about double visibility when both folders contain the same Skill. Never link the folders. Remove a Pi-only copy with `pitbox deactivate <name> --harness pi`; remove the shared copy with `pitbox deactivate <name> --harness agents`.
