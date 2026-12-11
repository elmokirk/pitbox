---
name: pitbox
description: Install, remove, activate, deactivate, update, tag, find, adopt or create Agent Skills for Claude Code, Codex, Grok Build (formerly Cursor), OpenCode and Pi through Pitbox. Use for every such request even when Pitbox is not named (for example "install the docx skill from anthropics/skills for Codex", "installiere", "deaktiviere", "tagge", "welche Skills sind installiert", "doppelte Skills", "for one project only", "nur in diesem Projekt"), and never copy or delete Skill folders by hand. Also covers workspaces, ingest, dedupe, packs, audits and publishing. Maps each request to the correct pitbox command, preview first.
metadata:
  author: pitbox
  version: 0.1.20
  pitbox_schema_version: "1"
  pitbox_created_at: "2026-09-11"
  pitbox_updated_at: "2026-12-10"
---

# Pitbox

Pitbox is the skill registry and control plane across agents. This skill maps the user's request onto the one correct `pitbox` command. Every operation has its own command (`init`, `sync`, `deactivate`, `remove`, `activate`, `adopt`, `update`, `pack`, `duplicate-audit`). Do not fall back to manual recipes such as `npx skills add`, `npx skills remove`, copying folders into agent directories, or deleting `_disabled-` folders by hand: the commands do verified installs and removals, receipts and operation logging themselves.

If `pitbox` is not on PATH, tell the user and ask before falling back. The CLI works without MCP.

## Invocation

```bash
pitbox <command> [args]
```

Pitbox uses `PITBOX_ROOT` when set; it must be a workspace with `product: pitbox` in `registry/skills.yaml`, or commands fail without falling back. Otherwise it searches upward from the current directory for that marker, then uses the default workspace that `pitbox init` recorded, then marked `~/pitbox`, so it works from any folder. On `no-workspace`, never create a new workspace on your own: ask the user for the path of their existing workspace, then run `pitbox init <that path>`, which changes no Skills and makes it the default. Create a new workspace with `pitbox init [path]` (default `~/pitbox`) only when the user asks, never by writing registry files by hand.

Target IDs: `agents`, `claude-code`, `codex`, `cursor`, `opencode`, `pi` (General agents -> `agents`; "Claude Code" -> `claude-code`, "OpenCode" -> `opencode`; "Grok Build" -> `cursor`, alias `grok-build`). If an agent's own folder is missing, the error names it; ask the user, or install to `--target agents` (General agents, read by OpenCode, Codex, Grok Build and Pi). Lists are comma-separated without spaces: `--skills gsap,vue`.

Each command has a stability tier shown in `pitbox --help`: `stable` (`init`, `ingest-from`, `validate`, `sync`, `status`, `doctor`, `add`, `remove`), `advanced` (everything else below). Prefer stable commands; when unsure about a flag, run `pitbox <command> --help` first.

## Why preview first

Preview reviewed mutations without `--yes`. When the preview returns a `plan_ref`, use it on apply. `connect` previews the config and checks it again on `--yes`. **Always run the preview first.** A clear user request is consent: when the user named the Skill and the target agents are clear, and the preview shows no High finding, no Medium finding other than `executable-file` (bundled scripts are normal in Skills), no name conflict and nothing beyond the request, apply right away with `--yes` and the preview’s `--expect <plan_ref>` when provided. Report one line (mention bundled scripts if any). Otherwise show the plan and ask. Exception: an import the user asked to stage for review (`add` or `ingest-from` without `--install`) lands in the private Inbox, so findings do not stop it; apply and report flagged and skipped names. Inbox cleanup uses `activate --clean-inbox`, which skips High-flagged Skills by itself. `activate <name> --accept-findings` lists High findings of an Inbox Skill; apply it only after the user has read them and explicitly accepted the risk. Read-only commands run directly. Add `--brief` to every command: one JSON line with `ok`, `plan_ref`, `did`, `warn`, `next`. If the error gives an operation ID, run `pitbox ops show <op>`. For the same preview, review findings with `--json` (High findings only, compact); `--verbose` lists every finding and can be very large, use it only when the user asks.

Previews of Sources with 1,000 or more Skills can take several minutes. Use a longer tool timeout or stage the Source in the Inbox without `--install`.
When `status` or `harness audit` shows a capped list, rerun with `--all` for every entry. Use `provenance list --json` for the full provenance list.

## Command map (request -> first command)

Find and inspect (read-only):

| User intent | First command |
|---|---|
| "Gibt es schon einen Skill für X?", "is there a skill for X" | `pitbox search <topic>` (e.g. `search pdf`; filters `--library`, `--layer`) |
| "welche Skills sind installiert / wo", drift between agents | `pitbox harness audit` |
| registry overview, authors and Source membership | `pitbox registry report` |
| "doppelte Skills finden", duplicates | `pitbox duplicate-audit` |
| trigger conflicts / overlapping descriptions | `pitbox trigger-audit` |
| status / versions | `pitbox status` |
| health, tools missing | `pitbox doctor` |
| schema check | `pitbox validate`; projections current? `pitbox registry check` |
| installed but ungoverned skills | `pitbox adopt` (no args = list) |
| Skills waiting in the Inbox | `pitbox status` (lifecycle `inbox`) |
| check a filed MCP request | MCP `request_status {id: "<request-id>"}` returns status, owner reason and next step |
| pending approval requests | `pitbox requests list`; detail `requests show <id> --json` |
| packs | `pitbox pack list` / `pack show <name> --json` |
| audit log, "what changed" | `pitbox ops log [n]` |
| provenance / settings | `pitbox provenance list` / `settings show` |
| outdated installer pin, missing Git | `pitbox doctor` |

Mutations (run the preview form below; add `--yes` only after confirmation):

| User intent | First command (preview) |
|---|---|
| "installiere den Skill <github-url>", "install this skill", a skills.sh link or `npx skills add ...` | Target = the agents the user named, else the current agent (ask only if ambiguous). Preview `pitbox add <src> --install <targets>`; apply with `--yes --expect <plan_ref>` when the preview is clean (see above), else show it and ask. Extract the source and optional `--skill` from pasted commands. |
| "install this skill library for <agent>", a repo with many Skills | `pitbox add <source> --install <agent> --brief`. If `warn` names High findings (Skill, rule, file and line) or `did` says "Nothing to apply", show those findings once and ask the user; the same preview with `--json` lists every finding. Ask the user to open the Inbox review or run `pitbox scan <name>` themselves; do not run it for them. On yes, preview again with `--accept-findings` and apply that plan with `--yes --expect <plan_ref>`. If you already applied without it, the High Skill stays in the Inbox: on yes run `pitbox activate <name> --accept-findings`, then `pitbox sync <name> --target <targets>` (preview each, apply with `--yes --expect`; the brief `next` names both). Never copy folders. |
| start from nothing, "set up Pitbox" | `pitbox init [path]` (default `~/pitbox`; editable in a terminal; `--json` previews without writing) |
| bring in skills from repo/URL/zip/path ("hol die Skills aus ...", "ingestiere") | `pitbox ingest-from <source>` (pass the URL/path as given) |
| create or edit a Skill (including skill-creator) | Write in the usual agent folder or source directory. Preview `pitbox adopt <name> --activate` for a new installed Skill (or `adopt --path <dir> --activate`) and apply with `--yes --expect <plan_ref>` when clean; the Skill stays usable throughout. For a governed Skill, preview `pitbox update <skill> --from <installed-dir>`. |
| govern local folders / .skill archives | `pitbox adopt --path <dir>` |
| upstream update check, "change nothing yet" | `pitbox update <skill> --check`; all skills: `pitbox update --all --check` |
| apply an update | `pitbox update <skill>` (preview diff) |
| install / sync a skill into an agent | `pitbox sync <skill> --target <harness>` |
| install a Skill only in this project ("nur in diesem Projekt", "projektweit", "only here", "for this repo") | `pitbox project install <skill> --json` from the project folder (it uses the Git top level); add `--target claude-code` or `--target agents` when the project has neither `.claude/` nor `AGENTS.md` (Claude Code reads `.claude/skills`; Codex, OpenCode, Pi and Grok Build read `.agents/skills`). Show the preview, apply with `--yes --expect <plan_ref>`. Only Active Skills install; for a new Skill first `pitbox add <source>` and `pitbox activate <name>` (preview each). Never copy Skill folders into a project by hand and never download them from GitHub into it |
| install a whole library in this project | `pitbox project install --source <owner/repo> --json`. If it is not in Pitbox yet: `pitbox add <owner/repo>`, then `pitbox activate --source <owner/repo>` (preview each, ask about High findings as above), then the project install |
| "is X here up to date?", "welche Skills liegen im Projekt" | `pitbox project status`; `differs` means outdated or edited here: show the next command (`project install <skill> --replace`, preview shows the files, the old copy is backed up) |
| make a project Skill global ("den will ich überall") | `pitbox add ./.claude/skills/<skill>` (or the `.agents/skills` path from `project status`), activate it, then `pitbox sync <skill> --target <agent>` |
| remove a Skill from this project only | `pitbox project remove <skill>`; a differing copy needs `--force` after the user saw the preview (a backup is kept) |
| install many / all active skills | `pitbox sync-all --target <ids>` or `sync-all --skills a,b --target <ids>` |
| align agents with each other | `pitbox harness sync --align <a,b>` |
| turn a skill off everywhere, keep it in the workspace | `pitbox deactivate <skill>` |
| delete a skill or a whole Source from the workspace ("lösch den Skill", "entferne alle Skills aus owner/repo") | `pitbox remove <skill...>` or `pitbox remove --source <owner/repo>`; show the preview, then apply with `--yes --expect <plan_ref>`. It uninstalls managed copies and drops the removed Skills from Packs (a Pack can end up empty; the preview says so, tell the user); for a Bundle member remove the Bundle root it names |
| remove from one agent only, keep elsewhere | `pitbox deactivate <skill> --harness <harness>` |
| deactivate several | `pitbox deactivate-selected --skills a,b` |
| activate a Skill from Inbox ("mach ihn aktiv") | `pitbox activate <skill>`; `activate --clean-inbox` takes Inbox Skills whose High findings are cleared and lists one `SOURCE` line per Source it touches |
| activate a whole Source from Inbox | `pitbox activate --source <source_id\|owner/repo>` (`source_id` from `pitbox status --json`) |
| install eligible Active Skills from a Source | `pitbox sync-all --source <source_id\|owner/repo> --target <ids>` |
| create / change / delete a pack | `pitbox pack create <name> --members a,b [--description text]` (`pack update` / `pack delete <name>`) |
| publish a pack as a GitHub repository | First ask the user "private or public?" and use private unless they say public. `pitbox pack publish <name> --repo <owner>/<name>` (add `--public` only after they said public), show the preview, apply with `--yes --expect <plan_ref>`. Public publishing previews "Will mark as shareable" for members it clears for sharing. A successful private publish preserves member manifests; a member marked personal blocks until the user takes it out of the Pack. Needs `gh auth login`; never handle tokens |
| export a pack folder without publishing | `pitbox pack export <name> --repo <owner>/<name>` |
| set provenance / labels | `pitbox provenance set <skill\|--all\|--library L> [--layer L] [--labels a,b]` |
| bulk tags | `pitbox provenance set --labels-map-file <file> --brief` |
| change a setting | `pitbox settings set <key> <value>` |
| approve / deny a request | `pitbox requests approve\|deny <id>` (approving a proposal applies its files after the reviewed plan; an `install-source` approval runs the reviewed `add --install` plan, with `--accept-findings` only after the user accepted the High findings; lifecycle and sync approvals record the decision and name the next command) |
| mirror metadata | `pitbox metadata-sync <skill\|--all>` |
| register the Pitbox MCP server in a client | `pitbox connect <claude-code\|codex\|opencode>` |

Never invent flags. If a request does not fit a row, start with the closest read-only command (`search`, `harness audit`, `status`) rather than guessing a mutation. Version the workspace with plain Git after reviewing the change (`git add`, `git commit`).

## Publishing

`pack publish` is private unless the user says public; a public Pack exposes its Skills to everyone. Review provenance and privacy flags, then get explicit user approval. Never `git push`, create repos, or copy Skill files publicly yourself.

## Guards

- Deactivate = deinstall: the skill stays in the registry, installed copies go away. Remove = delete from the workspace through `pitbox remove`, never with `rm` or `npx skills remove`.
- Never activate, sync or publish without explicit user intent. Use the Inbox review for bulk imports and whole Sources. Review proposals in the request queue.
- For bulk tags, use your file tool to write a temporary JSON file outside the workspace with a map such as `{"example-skill":["review"]}`. Preview with `pitbox provenance set --labels-map-file <file> --brief`. Use `--json` to inspect every Skill and its final tags, then apply with `--yes --expect <plan_ref>` and delete the temporary file. On POSIX shells, inline `--labels-map '<json>'` also works.
- `init` writes only the new workspace, never an agent, and refuses a non-empty folder that is not already a workspace.
- Don't assume universal `--json`/`--yes` support; flags from another command are rejected.

## Completion

Skill-changing commands regenerate the registry and repository map as part of the reviewed plan.

After a confirmed mutation: `pitbox validate` 0 errors, `pitbox registry check` PASS (`did: Completed` with `--brief`), and report the audit/report line (`harness audit`, `ops log 1`) that proves the requested end state.

Supported: Claude Code, Codex, Grok Build, OpenCode and Pi: global skill sync, plus project installs from your workspace (pitbox project).

Claude Code has its own folder. Codex reads ~/.agents/skills; Grok Build, OpenCode and Pi also read that shared folder and have optional own folders.

Pi reads ~/.agents/skills natively. ~/.pi/agent/skills is optional for Pi-only Skills. Pitbox warns about double visibility when both folders contain the same Skill. Never link the folders. Uninstall a Pi-only copy with `pitbox deactivate <name> --harness pi`; uninstall the shared copy with `pitbox deactivate <name> --harness agents`.
