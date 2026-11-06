# Pitbox

[![CI](https://github.com/elmokirk/pitbox/actions/workflows/ci.yml/badge.svg)](https://github.com/elmokirk/pitbox/actions/workflows/ci.yml)

[![Pitbox in 80 seconds: one Skill drifts across two agent folders; Pitbox scans every download, keeps one of two copies, switches a Skill off without deleting it, shows its plan before syncing six agents, audits every installation, takes agent proposals for your approval, bundles a Pack and runs locally as a CLI, a web UI and an MCP server](docs/assets/pitbox-hero.gif)](docs/assets/pitbox-hero.mp4)

One local, Git-versioned workspace of Agent Skills for people running two or more coding agents. Skills are folders of task instructions for an agent. Keep one reviewed source, sync into each harness (an agent runtime such as Claude Code or Codex), and see which installed copies have drifted. Scans and previews come before installation. One agent and a handful of Skills? `npx skills` is all you need.

**Quick first install:** Before npm publication, [verify the reviewed local archive](docs/site/getting-started/installation.md#install-a-reviewed-local-archive-before-npm-publication), then install that same file below (replace the example path). After publication, use `npm i -g pitbox` instead.

```bash
npm install --global --ignore-scripts "./artifacts/pitbox-0.1.0.tgz"
pitbox init                              # shows the plan, asks before writing
pitbox sync pitbox --target claude-code  # installs the example Skill into Claude Code
```

Already have Skills? [Bring your installed Skills into the workspace](#already-have-skills-bring-them-in). For a new source, add a Skill in one command, the way `npx skills add` does, except that the Skill also lands in your registry and you see the plan first. Choose this or the detailed Quickstart below for the same Skill:

```bash
cd ~/pitbox
pitbox add "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --install claude-code
```

One plan covers staging, activation and installation. `--install default` uses the enabled workspace targets. Without `--install`, a terminal run offers the same step as a question after staging.

Pitbox prints every plan before it writes. `init` and `sync` ask in a terminal; in scripts, and for other writes, review the plan and rerun the command with `--yes` (risky writes also take the printed `--expect PLAN_REF`). `init` creates `~/pitbox` with the active example `pitbox` Skill. Every Skill is scanned on ingest, adopt and update, and before sync. Local-first, MIT, no telemetry, no accounts, no daemon.

The first sync needs network to fetch the pinned `skills@1.7.4` installer through npx once; local workspace operations work offline, but npm may contact its registry on later syncs, and remote imports, source updates and explicit update checks still need network.

Windows, Linux and macOS are supported; see [Install](#install) for what was hand-tested.

Status: **v0.1, early.** The command-line tool, MCP server and optional local web UI are the product. Read the [limits](#limits) before you rely on it.

Docs: [documentation](docs/site/index.md), [quickstart](docs/site/getting-started/quickstart.md), [native agent plugins](docs/site/how-to/install-plugins.md), [changelog](CHANGELOG.md).

## Why Pitbox

Agent Skills are folders with a `SKILL.md` that teach an agent a task. A few are easy to manage by hand. Past a dozen, three problems show up:

- **Sprawl.** The same Skill sits in several harness folders, some copied, some linked, and none of them is clearly the original.
- **Silent rot.** Skills describe tools and conventions that keep changing. Nobody notices a Skill went stale until an agent gets something wrong.
- **Unclear provenance.** You cannot tell which source version an installed copy came from or whether it still matches your reviewed source.

Pitbox keeps one reviewed source and reports drift between it and your installed copies. It does not measure whether a Skill improves your agent's results.

## How it works

```text
 sources                      your workspace (a Git repo)                 harnesses
 -------                      --------------------------                  ---------
 GitHub repo --+               skills/in-progress/   staged, never installed
 skills.sh URL+-- ingest -->        |                                     +-> Claude Code
 folder / ZIP-+                     | activate                            +-> GitHub Copilot
                                    v                         sync -------+-> Codex
                              skills/active/        reviewed, installable +-> Cursor
                              registry/             generated index       +-> OpenCode
                                    ^                                     +-> Pi (General agents; own folder optional)
                                    +---- harness audit compares installed copies with this
```

1. **Ingest** copies a Skill from its source into `skills/in-progress/` and records where it came from (URL and commit) in the Skill's `skill.yaml`.
2. **Activate** moves a Skill you reviewed into `skills/active/`. Only active Skills can be installed.
3. **Sync** installs an active Skill into shared or Claude Code folders through the pinned upstream [`skills`](https://skills.sh) installer.
4. **Harness audit** reads what each harness really has and reports copies that drifted from the workspace.

The workspace is plain files in Git. You can read, diff and revert committed workspace changes with the tools you already use. Agent installations are outside that history: review [target removal](docs/site/how-to/install-targets.md) and [installation backups and recovery](docs/site/how-to/install-targets.md#backups-before-overwriting-copies) separately.

## Install

Requirements: Node 22.20+ and npm. Git is recommended for workspace history (and needed for the Git commit in Quickstart).

The CLI has exactly two direct runtime dependencies: `@clack/prompts` and `yaml`. The optional UI ships as a built app containing [third-party code](THIRD-PARTY-NOTICES.md); sync uses the separate pinned `skills@1.7.4` installer.

Windows, Linux and macOS. v0.1 was developed and hand-tested on Windows 11; CI targets Node 22 and 24 on all three operating systems. Linux and macOS have no manual test pass. The CI results for the reviewed commit show which jobs actually passed.

Configure Git once before your first commit (use your own name and email):

```bash
git config --global user.name "Your Name"
git config --global user.email "<your-email>"
pitbox doctor
```

`init` defaults to `~/pitbox`, which Pitbox finds from anywhere after creation.
Preview before confirming. See [Contributing](CONTRIBUTING.md) for checkout setup.
Later updates: [Upgrade Pitbox and its plugins](docs/site/how-to/upgrade.md) without replacing your workspace.

## Already have Skills? Bring them in

Inside the workspace created above, start with one to three installed Skills. List them, choose an ungoverned name, then adopt and review it. Replace `your-skill` with that name and each `PLAN_REF` with the value from the immediately preceding preview. Adopt copies the source; the existing harness installation stays intact. Identical copies in several agent folders become one candidate; different copies require an explicit `--path` after review. Activation and sync are separate, optional steps when you want Pitbox to manage an installation.

```bash
cd ~/pitbox
pitbox adopt
pitbox adopt your-skill --require-plan --json
pitbox adopt your-skill --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
pitbox validate
pitbox activate your-skill
pitbox activate your-skill --expect PLAN_REF --yes # replace PLAN_REF with the value printed above
pitbox sync your-skill --target codex
pitbox sync your-skill --target codex --yes
```

The sync example selects Codex, which maps to General agents, a shared folder read by five supported harnesses. Choose only the [install folders](docs/site/how-to/install-targets.md) you want to manage; adopting a Skill does not require installing it into every agent. Review the actual sync plan even if that Skill is already installed: activation can change metadata.

For the rest of your collection, use [`adopt --all` or `init --adopt all|none`](docs/site/getting-started/create-a-workspace.md#bring-installed-skills-into-the-workspace): each batch stages at most 500 Skills and reports `remaining`. Review skipped conflicts and repeat for any remaining candidates. For Skills already in the workspace, [`pitbox diff`](docs/site/reference/diff.md) compares installed copies before you decide which one to keep.

## Quickstart

This walk-through continues in the workspace from the first install, brings in the design Skill from the public [`pbakaus/impeccable`](https://github.com/pbakaus/impeccable) repository, and installs it into Claude Code. It is an alternative to `pitbox add … --install` above: if you completed that command, skip this walkthrough because the Skill is already imported, active and installed. Otherwise, use these separate steps to review a new Skill before it reaches an agent.

```bash
# 1. Enter the workspace from the first install (use your chosen path if different).
cd ~/pitbox

# 2. Stage one Skill from GitHub under a source prefix
pitbox ingest-from "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --yes

# 3. Check the workspace
pitbox validate

# 4. Promote the staged Skill. The first call prints the plan and a plan_ref.
pitbox activate pbakaus-impeccable
pitbox activate pbakaus-impeccable --expect PLAN_REF --yes # replace PLAN_REF with the value printed above

# 5. Install it into Claude Code: preview first, then confirm
pitbox sync pbakaus-impeccable --target claude-code
pitbox sync pbakaus-impeccable --target claude-code --yes

# 6. Check the result and commit it
pitbox status                 # pbakaus-impeccable is governed
pitbox harness audit          # and installed in claude-code
git add -A
git commit -m "Add pbakaus-impeccable"
```

What happened:

- Scan findings appear in the preview; `pitbox scan <skill>` clears the changed-content warning after a reviewed hand edit.
- The repository ships copies of its Skill for several agents. Pointing `ingest-from` at one folder stages exactly one copy.
- `--rename` adds a source prefix, reducing collisions with another `impeccable` from a different author.
- `activate` needs the `plan_ref` from its own preview. If the workspace changed in between, the reference no longer matches and nothing is written.
- For a repository with several Skills, run `ingest-from` in a terminal and stage them as one library with a member prefix.

More detail: [Create a workspace](docs/site/getting-started/create-a-workspace.md), [Quickstart](docs/site/getting-started/quickstart.md), [Sync Skills](docs/site/how-to/sync-skills.md).

## Security scan

Every Skill is scanned on ingest, adopt and update, and before sync. Plans show file/line findings. Strict mode shows each blocking finding with file and line, then stops. `--strict` blocks high findings and stale sync receipts. Set `preferences.scan.strict` for a workspace default, or use `--no-strict` after review. Run `pitbox scan <skill>` after a hand edit. The scan reads files only: it is a tripwire, not a sandbox. [Rules, limits and false positives](docs/site/guide/security-scan.md).

After Install, scan the bundled operator Skill in your workspace without installing anything:

```bash
pitbox scan pitbox --strict
```

## Everyday commands

[Check workspace health](docs/site/how-to/check-health.md) with `pitbox doctor`: read-only checks, clear fix hints and offline installer probing. Contributors can run `npm run test:e2e` and `npm run test:stress` with isolated fixtures and no network.

Seven commands carry the compatibility promise and are marked `stable` in `pitbox --help`: `init`, `ingest-from`, `add`, `validate`, `sync`, `status` and `doctor`. Everything else is `advanced` (supported, may change between releases).

| Command | What it does |
|---|---|
| `pitbox init [path]` | Create a workspace (default `~/pitbox`): folders, registry, `.gitignore`, `git init`, the example `pitbox` Skill. Writes nothing into any harness. |
| `pitbox add <owner>/<repo>[/<skill>]` / `pitbox` | Short form of `ingest-from`; use `pitbox add <source> --skill <name>` to select one Skill; bare `pitbox` shows status and next steps. |
| `pitbox ingest-from <source> [--rename <name>]` | Stage Skills from a GitHub URL, a skills.sh URL, `owner/repo` shorthand, a pasted `npx skills add` command, a folder, a ZIP or a `.skill` file. `--rename` sets the staged name for a single Skill. |
| `pitbox validate` | Check every `skill.yaml` and `SKILL.md` in the workspace. |
| `pitbox sync <skill> --target <harness>` | Install an active Skill. Without a name it asks which Skills and harnesses you want. |
| `pitbox status` | List governed Skills with their versions. |
| `pitbox doctor [--check-updates]` | Validate the workspace and check Node, Git and the installer pin offline. Add `--check-updates` to query npm latest; update Pitbox to move the pin. |
| `pitbox harness audit` | Show what each harness has installed and which copies drifted. |
| `pitbox update <skill>` | Preview an update from the recorded source; `--all` checks every Skill. |
| `pitbox deactivate <skill>` | Removes a Skill from all harnesses and marks it staged (in-progress) again (the folder stays in `skills/active/`). |
| `pitbox adopt [name] [--path <folder>] [--all]` | List installed Skills and governance status; with a name, `--path` or `--all`, preview copying Skills into the workspace for review. |

Deactivation changes lifecycle state in the registry only; files stay where they are, so the folder name may differ from the displayed lifecycle.

Commands find the workspace through `PITBOX_ROOT` if it is set, otherwise they search upward from the current folder for the `product: pitbox` marker, then try a marked `~/pitbox`. Outside a workspace they stop and point you to `pitbox init`.

### Review health, tags and updates

<!-- e2e:maintenance -->
```bash
pitbox doctor --json
pitbox provenance set pitbox --labels review --json
pitbox provenance set pitbox --labels review --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
pitbox registry report --json
pitbox harness audit --json
pitbox update --all --check --json
pitbox update --all --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
pitbox status --json
```

Replace each `PLAN_REF` with `data.plan_ref` from its immediately preceding
preview or check. The tag command changes the bundled example Skill. The generated
`registry/install-status.json` exposes `updated` and `updated_by`, shown as **Updated** and **Updated by**
in the UI. Tags appear in `tag_vocabulary`. Audit reports `in_sync`,
`older_copy`, `differs`, `changed`, `broken`, `invalid`, `missing`,
`not_installed` or `foreign` for each target. An active Skill still declaring a
removed target is `missing`; a staged Skill without a copy is `not_installed`.
Batch checks fetch recorded GitHub sources. With no such sources, they report
that there is nothing to update; stop there. Installed copies are [backed up before every overwrite](docs/site/how-to/install-targets.md#backups-before-overwriting-copies), with automatic recovery after an external installer failure. [Batch updates](docs/site/reference/update-all.md) apply with `--yes --expect PLAN_REF` from `update --all --check --json`; high findings block the batch unless explicitly reviewed with `--allow-findings "<reason>"` on both commands. Single and bulk tag editors suggest existing workspace tags by usage: [Edit tags](docs/site/how-to/edit-tags.md).

Full list: [Commands](docs/site/reference/commands.md).

## Optional local UI

Prefer a browser? Run `pitbox ui` inside your workspace. The local app shows Skills, installations, Inbox and private Packs with the same reviewed CLI plans, with severity badges throughout. Choose per-Skill install folders with [Manage in agents](docs/site/how-to/use-the-local-ui.md#manage-skills-in-agents), [bring installed Skills into a new workspace](docs/site/how-to/use-the-local-ui.md#first-run), edit bundle text or its Description with a reviewed diff, scan and patch version ([Edit a Skill](docs/site/reference/edit.md)), keep a reviewed installed copy as the workspace version, activate staged Skills while choosing agents and curate Pack members in one dialog, and [check updates from their sources](docs/site/how-to/use-the-local-ui.md#update-skills-from-their-sources); network checks run only when requested. Details and action feedback: [Use the Local UI](docs/site/how-to/use-the-local-ui.md).

[Compare copies](docs/site/reference/diff.md) checks one Skill at a time without writing the global audit snapshot; `pitbox harness audit --skill your-skill --json` provides the same scoped read.

![Pitbox local UI: nine Skills with their installations per agent](docs/site/assets/local-ui-skills.png)

## Packs

Standalone [Pack repositories](docs/site/how-to/publish-a-pack.md) install with `npx skills add` and as Claude Code marketplaces. Export with `--repo <owner>/<name>` and `--license <file>` for ready-to-run commands. Review publication eligibility through `pitbox provenance set <name> --publication eligible --json`.

## Extend your agents

Pitbox works without any of the following. Each one gives agents a better way to use it. Hermes Agent has a plugin and manual MCP integration, but no dedicated Skill-sync adapter in v0.1. It can read the shared Skills folder after configuration; see [Connect Hermes](docs/site/how-to/connect-hermes.md) and its [plugin](docs/site/how-to/install-plugins.md#hermes).

### Claude Code plugin

The plugin installs two things into Claude Code: the `pitbox` operator Skill, which maps requests like "install this Skill into Codex" to the right command, and the Pitbox MCP server. The CLI must already be installed (see [Install](#install)).

```text
/plugin marketplace add elmokirk/pitbox
/plugin install pitbox@pitbox
```

Restart Claude Code and start it inside your workspace, or set `PITBOX_ROOT`. `/mcp` then lists `plugin:pitbox:pitbox` as connected. The plugin contains no copy of the CLI. Its launcher finds the installed `pitbox` package through `npm root -g`; set `PITBOX_PACKAGE` to the package folder if you installed it somewhere else.

### MCP server for Codex, OpenCode and Claude Code

The MCP server lets an agent search the registry, read Skill details and drift reports, and file requests: install this Skill, review this draft I wrote. Agents only request. [Review the queue and proposal diff](docs/site/how-to/review-agent-requests.md); approving a proposal applies its files to the workspace. Lifecycle and sync requests name the separate command to run, approving a lifecycle or sync request records the decision only, and an approved request offers a separate reviewed follow-up in the Inbox. Linked target folders count once and are managed through their canonical target. The agent can check a request's decision with the read-only [`request_status`](docs/site/reference/mcp-tools.md#check-a-request-decision) tool.

[Skill change history](docs/site/guide/change-history.md) records Updated and Updated by for edits, tags, imports and approved proposals. Enable the columns in Skills or open the Skill page. MCP actor names are reported by the client. Stale UI previews refresh for another review before applying.

Add the [copy-ready discovery instruction](docs/site/how-to/connect-agents.md#ask-agents-to-check-the-registry) to AGENTS.md or CLAUDE.md so agents search before non-trivial tasks.

`connect` writes the client entry for you and pins the workspace through `PITBOX_ROOT`:

```bash
pitbox connect codex          # preview the target file and entry
pitbox connect codex --yes    # back up the config, then write the entry
```

Clients: `claude-code` (Claude CLI user scope; `--project` selects project `.mcp.json`), `codex` (`~/.codex/config.toml`) and `opencode` (`opencode.json`). Claude Code checks the existing entry first; without its CLI, Pitbox prints the exact registration command. An existing, different `pitbox` entry is never overwritten. Use either the plugin or `connect claude-code` for Claude Code, not both. Details and manual entries: [Connect your agents](docs/site/how-to/connect-agents.md), [MCP tools](docs/site/reference/mcp-tools.md).

### The operator Skill in other harnesses

Every new workspace contains the `pitbox` operator Skill. Install it like any other Skill:

```bash
pitbox sync pitbox --target codex --yes
```

Pi reads General agents (`~/.agents/skills`) natively. Its own folder is optional for Pi-only Skills; see [Shared folder or the agent's own folder](docs/site/how-to/install-targets.md#shared-folder-or-the-agents-own-folder).

## Supported harnesses

Scope: global skill sync; project scope follows in v0.2. See [supported harnesses](docs/site/reference/harnesses.md) for paths, shared-directory safety and installer limits. MCP `connect` supports Claude Code, Codex and OpenCode only.

| Harness | Automated tests | Manually verified |
|---|---|---|
| Claude Code | offline installer path contract; real offline copy install; synthetic sync, audit, drift, adopt and removal | yes |
| Codex | offline installer path contract; real offline copy install; synthetic sync, audit, drift, adopt and removal | yes |
| OpenCode | offline installer path contract; real offline copy install; synthetic sync, audit, drift, adopt and removal | no (path changed) |
| Pi | offline installer path contract; real offline copy install; synthetic sync, audit, drift, adopt and removal | no |
| GitHub Copilot | offline installer path contract; real offline copy install; synthetic sync, audit, drift, adopt and removal | no |
| Cursor | offline installer path contract; real offline copy install; synthetic sync, audit, drift, adopt and removal | no |

Automated tests run against temporary folders, never against your real harness folders. "Manually verified" records prior human use, not a new verification of this installer pin. General agents (`agents`) serves Codex, Cursor, GitHub Copilot, OpenCode and Pi together. Claude Code and available harness-own folders are separate install targets.

## Safety model

- **Preview first.** Every command that writes prints its plan. In a terminal it asks before writing; `--yes` confirms. With `--json` and without `--yes`, a command returns the plan and writes nothing, so scripts and agents can read the plan and repeat the command with `--yes`.
- **Plan references.** Risky commands (`activate`, `sync-all`, `deactivate-selected` and others) accept `--expect PLAN_REF`. If the state changed since the preview, the command refuses.
- **Git undoes workspace changes.** Commit reviewed workspace changes, then use `git revert` to undo a commit. Installed agent copies require separate [removal or backup recovery](docs/site/how-to/install-targets.md#backups-before-overwriting-copies).
- **Local and opt-in.** Only `pitbox ui` opens a loopback port; Ctrl+C stops it. Pitbox collects no usage data.
- **Network only when you ask.** `ingest-from` and `update` fetch the source you name. `sync` runs the pinned `skills` installer through `npx` (downloaded on first use) with its telemetry turned off. Deactivation removes only the reviewed local entries.
- **Stable JSON.** Every `--json` response has the same envelope with a `schema_version`. See the [JSON contract](docs/site/reference/json-contract.md).

## Why not just `npx skills`?

As of 2026-11-05, [skills.sh](https://skills.sh) (`npx skills`) is where people find and install Skills, and Pitbox uses that installer for shared and Claude Code copies and bounded native copies for harness-own targets. It also supports listing, checking, updating and removing Skills, including installation into multiple agents. Pitbox adds a reviewed, Git-owned canonical source, state-bound change plans and drift reporting against that source. The upstream [skills README](https://github.com/vercel-labs/skills) was rechecked on 2026-11-05; this is a capability comparison, not a security benchmark.

| Job to be done | `npx skills` | Harness-native | Pitbox |
|---|---|---|---|
| Install one Skill into one agent | one command | copy the folder by hand | `pitbox sync`, plan first |
| Keep the source of truth in your own Git | installs from any repository | no, each harness keeps its own copy | yes, the workspace is the source every install comes from |
| Add a second and third harness | select multiple agents in one install | copy folders again | selected targets from the same reviewed source |
| See what a Skill does before it runs | inspect source and upstream review information | inspect source yourself | local file/line findings before approval; not a security guarantee |
| Know what each harness really holds | `list` for inventory; `check`/`update` for upstream changes | look into each folder | `pitbox harness audit` compares installed bundles with the workspace |
| Turn a Skill off without deleting it | `npx skills remove` | delete the folder | `pitbox deactivate` previews and removes the reviewed copies |
| Publish a curated set as its own repository | maintain a source repository yourself | maintain folders yourself | `pitbox pack export`; consumers need no Pitbox |

Pitbox focuses on preview-first writes, plan references (`plan_ref`) to bind risky approvals to reviewed state, scans on ingest, adopt and update and before sync, seven stable commands, and MCP requests that need human approval. The alternatives cover more kinds of agent configuration: [tackroom](https://github.com/yourconscience/tackroom) also syncs roles, MCP servers, hooks and memory, with commit-pinned externals; [HarnessKit](https://github.com/RealZST/HarnessKit) also manages MCP servers, plugins, hooks, configs, memory and rules. Pitbox v0.1 manages Skill content and its own MCP connection, without that broader configuration sync. Both alternatives also offer security checks; scanning alone is not a difference.

### Alternatives (checked 2026-10-22)

HarnessKit and tackroom were rechecked against their READMEs on 2026-11-05. Both also describe audit/recovery workflows; a central Git repository, a GUI or a scanner alone is not unique to Pitbox. These are vendor descriptions, not independently tested comparisons.

| Project | What it is |
|---|---|
| [HarnessKit](https://github.com/RealZST/HarnessKit) | Skills, MCP, plugins, hooks, memory and a GUI |
| [tackroom](https://github.com/yourconscience/tackroom) | Go tool covering 15 harnesses: skills, roles, MCP, hooks, memory, a lockfile, a web UI and an external-skill audit |
| [skillstash](https://github.com/Duducoco/skillstash) | Git-based skill sync |
| [skilldock](https://github.com/wanghuan9/skilldock) | GUI for `npx skills` |
| [skillwarden](https://github.com/wookat/skillwarden) | Skill scanner |
| [skillgate](https://skillgate.sh) | Skill scanner |

## Roadmap

See the [public roadmap](docs/site/roadmap.md).

## Limits

- Global target folders have no cross-workspace ownership warning. Two workspaces syncing the same Skill name can replace the same installation. Keep one authoritative workspace per global Skill set; do not use a second workspace as an isolated harness sandbox. See [global sync limits](docs/site/how-to/sync-skills.md#one-workspace-owns-the-global-skill-set).
- The scan is a tripwire, not a review; read a source before you ingest it. Installed Skills run with your agent's permissions.
- v0.1 installs copies on every platform. Copies need a re-sync after their source changes; `pitbox harness audit` shows the observed mode and drift.
- The optional web UI runs locally on your computer. Remote agents can reach the stdio MCP server over [SSH](docs/site/how-to/connect-remote-agents.md); team access controls are not built.
- `0.x` releases may change the `--json` contract. Every breaking change is listed in the [changelog](CHANGELOG.md).

## Documentation

- [Documentation home](docs/site/index.md)
- [User flows](docs/site/guide/user-flows.md): what you can do, step by step
- [Why Pitbox](docs/site/guide/why-pitbox.md) and [Install with an Agent](docs/site/how-to/install-with-an-agent.md)
- [Connect Remote Agents](docs/site/how-to/connect-remote-agents.md), [New Machine Setup](docs/site/how-to/new-machine.md) and [Uninstall](docs/site/how-to/uninstall.md)
- [Core concepts](docs/site/guide/core-concepts.md) and the [glossary](CONTEXT.md)
- [Commands](docs/site/reference/commands.md) and the [JSON contract](docs/site/reference/json-contract.md)
- [Troubleshooting](docs/site/how-to/troubleshoot.md): installer causes and recovery with `sync` after a failed `add --install`.
- [Choose install folders](docs/site/how-to/install-targets.md): install and remove selected Skills per target, or replace a changed copy after review.
- [Release to npm](docs/site/how-to/release-to-npm.md) for package maintainers

## Contributing

Bug reports, fixes and new harness adapters are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); agents working on this repository read [AGENTS.md](AGENTS.md). Report security issues privately as described in [SECURITY.md](SECURITY.md). Teams: setup help and team features, open a [GitHub Discussion](https://github.com/elmokirk/pitbox/discussions).

## License

MIT. See [LICENSE](LICENSE).
The package bundles third-party code under its own licences, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
