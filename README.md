<p align="center">
  <img src="docs/assets/pitbox-mark.svg" width="64" height="64" alt="Pitbox cube logo">
</p>
<h1 align="center">Pitbox</h1>
<p align="center"><strong>All your Skills. One home. Every agent.</strong></p>

Pitbox gives reviewed Skills a home you own and lets you carry them across coding agents. Developers using two or more coding agents can keep one source, review changes before installation and compare installed copies.

A Skill is a folder containing `SKILL.md` instructions for an agent. A workspace is your Git-backed collection of reviewed Skills. Scans flag possible risks; they cannot prove a Skill is safe or useful, or that it improves agent performance.

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <a href="#install"><img src="https://img.shields.io/badge/node-%3E%3D22.20-green" alt="Node 22.20 or newer"></a>
  <a href="#what-pitbox-installs"><img src="https://img.shields.io/badge/runtime%20deps-2-blue" alt="2 direct CLI runtime dependencies"></a>
</p>

<!-- Owner: after publication, add these badges:
[![npm version](https://img.shields.io/npm/v/pitbox)](https://www.npmjs.com/package/pitbox)
[![CI](https://github.com/elmokirk/pitbox/actions/workflows/ci.yml/badge.svg)](https://github.com/elmokirk/pitbox/actions/workflows/ci.yml)
-->

<p align="center">
  <a href="#how-it-works">How it works</a> · <a href="#features">Features</a> · <a href="#install">Install</a> · <a href="#quickstart">Quickstart</a> · <a href="#workspaces-one-or-many">Workspaces</a> · <a href="docs/site/index.md">Docs</a>
</p>

<p align="center">
  <a href="docs/assets/pitbox-hero.mp4"><img src="docs/assets/pitbox-hero-poster.png" width="462" height="260" alt="Frame from the Pitbox launch film"></a><br>
  <a href="docs/assets/pitbox-hero.mp4"><strong>Watch the launch film</strong></a>
</p>

<!-- Owner: after publishing, drag docs/assets/pitbox-hero.mp4 into the GitHub web editor. Replace the poster image link above with the resulting user-attachments URL on its own line for an inline player. -->

## What is Pitbox?

v0.1 includes a command-line tool, an optional browser app and an MCP connection that lets agents call Pitbox tools. MCP means Model Context Protocol.
An agent is a coding tool such as Claude Code or Codex. Pitbox calls an agent integration a harness in the CLI.

## Why Pitbox

| When Skills get scattered | What Pitbox gives you |
|---|---|
| Which copy is the original? | One reviewed source in your own Git repository. |
| What am I about to install? | Scan findings and a change plan before you confirm. |
| Did an agent's copy change? | An installation audit and file comparison against your source. |
| An agent wants a new Skill. | A request or proposed diff for you to review. |

One agent and a handful of Skills? `npx skills` may be all you need.
`npx skills` already installs into multiple agents and can list, check, update and remove Skills.
Pitbox uses its installer and adds a reviewed Git source, approvals tied to the current plan, and drift comparisons against that source.
See [Why Pitbox](docs/site/guide/why-pitbox.md). There are no Pitbox benchmarks or measured agent-quality claims.

## How it works

```mermaid
flowchart TD
  A["Import or adopt Skills"] --> B["Review files and scan findings"]
  B --> C["Activate reviewed Skills"]
  C --> D["Confirm the installation plan"]
  D --> E["Install copies in your agents"]
```

Staged means copied into your workspace and waiting for review. Existing installations stay in place during import or adoption.
Activation allows new installations. Audit installed copies against your workspace after changes.

## Features

| Benefit | What you get |
|---|---|
| [Review before installation](docs/site/guide/security-scan.md) | See files, scan findings and destinations before confirming. |
| [Catch changed copies](docs/site/reference/diff.md) | Compare installed files with your reviewed workspace source. Replaced copies get backups. |
| [Find the right Skill](docs/site/reference/commands.md#search-and-description-audits) | Ranked keyword search with BM25 across names, descriptions, tags and Libraries. BM25 ranks matches by the words in your query. |
| [Improve descriptions](docs/site/reference/commands.md#search-and-description-audits) | Inspect overlapping trigger text and [exact duplicate content](docs/site/reference/duplicate-audit.md). These checks do not measure agent quality. |
| [Let agents request changes](docs/site/reference/mcp-tools.md) | MCP tools and [plugins](docs/site/how-to/install-plugins.md) let agents search and submit proposals for your review. |
| [Track versions and updates](docs/site/guide/change-history.md) | Review upstream changes, keep snapshots and commit workspace changes to Git history. |
| [Choose where Skills run](docs/site/how-to/install-targets.md) | Install in six supported agents. Switch a Skill off without deleting its source. |
| [Review in your browser](docs/site/how-to/use-the-local-ui.md) | Browse Skills, compare copies and confirm the same plans as the CLI. |
| [Share selected Skills](docs/site/how-to/publish-a-pack.md) | Export a Pack as a repository others can install without Pitbox. A Pack is a saved selection of Skills. |

See [Capabilities](docs/site/capabilities.md) for the matching commands and limits.

## Install

You need Node 22.20+ and npm. Git is recommended for workspace history.
Windows, macOS and Linux are supported. Manual testing has been on Windows 11; see [installation and test coverage](docs/site/getting-started/installation.md) for the limits.

### What Pitbox installs

| Part | What it uses |
|---|---|
| CLI runtime | Two direct dependencies: `@clack/prompts` and `yaml`. |
| Sync installer | Pinned `skills@1.7.4`, run through `npx` for shared and Claude Code installs. Own-folder targets use local copies. |
| Optional UI | A bundled browser app with [third-party notices](THIRD-PARTY-NOTICES.md). Start it with `pitbox ui`. |

No telemetry, no account, no background daemon. The first sync needs network to fetch the installer.
Local workspace operations work offline. Later syncs may contact npm; remote imports, source updates and explicit update checks need network.
See [upgrade instructions](docs/site/how-to/upgrade.md) for later releases.

## Quickstart

For this trial, use a fresh terminal outside an existing Pitbox workspace, with `PITBOX_ROOT` unset. Run one command at a time and keep the default `~/pitbox` folder.

<!-- e2e:first-success -->
```bash
npm install --global pitbox
pitbox init
pitbox sync pitbox --target claude-code
pitbox harness audit --skill pitbox
```

Review and confirm the creation and installation prompts. Skip the optional offer to adopt existing Skills for this first try.
In the `pitbox` row, the Claude Code column should say **In sync**. Missing installations in other agents are expected. For the shared target, check **General agents** instead.
For Codex, Cursor, Copilot, OpenCode or Pi, use `--target agents`; this shared installation serves all five.
General agents is the shared Skills folder read by Codex, Cursor, GitHub Copilot, OpenCode and Pi.

`init` creates `~/pitbox` with an active example Skill. With Git installed, `init` also initializes version history. It writes nothing into agent folders.
For guided setup, start with [Agent setup](docs/site/getting-started/agent-setup.md).

## Next: add your own Skills

Read an external source before importing it. Follow [add, review and install](docs/site/getting-started/quickstart.md) for one Skill, or [bring existing Skills into Pitbox](docs/site/reference/adoption-selection.md).

Start with one to three installed Skills. Adopt copies into the workspace for review while leaving their existing installations intact.
Identical installed copies become one candidate. For different copies, compare them and select a source with `--path`.
Scan findings appear in the preview. After reviewing a hand edit, `pitbox scan <skill>` clears its changed-content warning; it does not approve the edit for you.
Adopted Skills have no known upstream source. Update checks skip them until you [record a verified source](docs/site/reference/adoption-selection.md#record-a-verified-upstream-source).

For a larger collection, use [batch or selected adoption](docs/site/reference/adoption-selection.md). Installed-copy content classification ignores line endings and timestamps for conflicts.
The UI's **Bring installed Skills…** page (`/skills/import`) lets you Review whole units, Resolve content differences and Confirm the strict plan. High findings can be left out before checking again; results offer View Skills and Import more.
If a Skill cannot load, [fix the named file and refresh](docs/site/how-to/troubleshoot.md#skill-missing-from-the-app).

## Sync and manage

Scope: global skill sync; project scope follows in v0.2.
Only active Skills can be newly installed. Follow [activation and sync](docs/site/how-to/sync-skills.md) and [installation backups and recovery](docs/site/how-to/install-targets.md#backups-before-overwriting-copies).

General agents is a shared folder. Installing or removing there affects Codex, Cursor, GitHub Copilot, OpenCode and Pi together.
Claude Code uses its own folder. Other [agent-specific folders](docs/site/how-to/install-targets.md) are available when configured.
Pi reads General agents natively; its own folder is optional for Pi-only Skills.

`pitbox deactivate <skill>` removes reviewed agent copies and marks it staged again. The source folder stays where it is, even under `skills/active/`.
Retired is a separate manual lifecycle state that blocks new installs; it does not prove installed copies were removed.
See [lifecycle and removal](docs/site/how-to/remove-a-skill.md).

Seven commands carry the compatibility promise and are marked `stable` in `pitbox --help`: `init`, `ingest-from`, `add`, `validate`, `sync`, `status` and `doctor`. Everything else is advanced and may change between releases.
Bare `pitbox` shows status and next steps. `pitbox add <source> --skill <name>` selects one Skill. See [commands and maintenance examples](docs/site/reference/commands.md).
For scripts, a plan reference identifies the exact preview you reviewed. See [JSON automation](docs/site/reference/json-contract.md) before using `--expect PLAN_REF`.

## Connect your agents

[Native plugins](docs/site/how-to/install-plugins.md) add registry reminders and discovery tools.
For a manual MCP connection, preview `pitbox connect codex`, then confirm with `pitbox connect codex --yes`.
`connect` supports Claude Code, Codex and OpenCode. Choose one route per client to avoid duplicate servers.
Restart the client and verify its connection. Bind it to your workspace with `PITBOX_ROOT`.

Agents can search, propose Skill edits and request installations. Approving a proposal applies reviewed files to the workspace.
Lifecycle and sync approval records a decision only; installation needs a separate reviewed action.
See [agent connections](docs/site/how-to/connect-agents.md), [request review](docs/site/how-to/review-agent-requests.md) and [MCP tools](docs/site/reference/mcp-tools.md).

## Workspaces: one or many

Use one workspace unless collections must stay in separate repositories. Separate workspaces do not isolate agent installations.
Never sync two workspaces into the same agent folder. v0.1 does not warn about competing workspaces.
Switch with `cd` or `PITBOX_ROOT`; bind MCP and plugin connections to the intended workspace with `PITBOX_ROOT`.
The visible `~/pitbox` folder holds your own work. You can choose any path with `pitbox init <path>`.
Read [Workspaces: one or many](docs/site/guide/workspaces.md) for discovery order, switching and team Packs.

## Safety model and limits

Every Skill is scanned on ingest, adopt and update, and before sync.
Strict mode shows each blocking finding with file and line, then stops. Read [grouped scan findings](docs/site/how-to/read-scan-findings.md): high by default, explicit hidden counts, severity and sort options.
The scan is a tripwire, not a review; read a source before you ingest it.
It cannot prove a Skill is safe or useful. Skills run with your agent's permissions.

- Review every write plan. Use `--yes` only after review, and the printed `--expect` reference where required. A changed plan needs another review.
- Strict sync blocks high findings and missing or stale scan receipts. After a reviewed edit, rescan before syncing. [Scan limits](docs/site/guide/security-scan.md).
- v0.1 uses copies and global agent folders. Project scope and cross-workspace ownership warnings are planned. Re-sync after source changes and audit the result.
- The optional UI runs locally. Remote agents can reach the stdio MCP server over [SSH](docs/site/how-to/connect-remote-agents.md); team access controls are not built.
- Git restores committed workspace files. Use separate [removal or backup recovery](docs/site/how-to/install-targets.md#backups-before-overwriting-copies) for agent installations. `0.x` JSON contracts may change; check the [changelog](CHANGELOG.md).

```bash
pitbox scan pitbox --strict
```

This scans the bundled example after installation without installing anything.

## Roadmap

- v0.2: reproducible Pack installs, project scope, broader inventory, more agents and safer management across workspaces.
- After that: shared agent definitions and MCP configuration.
- Skill Lab as a planned add-on for evaluating Skills, outside the v0.1 package.

See the [public roadmap](docs/site/roadmap.md) for scope. These are plans, not shipped features or delivery dates.

## Documentation

- [Documentation home](docs/site/index.md), [user flows](docs/site/guide/user-flows.md) and [core concepts](docs/site/guide/core-concepts.md).
- [Agent setup](docs/site/getting-started/agent-setup.md).
- [New machine setup](docs/site/how-to/new-machine.md) and [uninstall](docs/site/how-to/uninstall.md).
- [Sync Skills](docs/site/how-to/sync-skills.md), [compare copies](docs/site/reference/diff.md) and [Packs](docs/site/how-to/publish-a-pack.md).
- [Commands](docs/site/reference/commands.md), [JSON contract](docs/site/reference/json-contract.md), [troubleshooting](docs/site/how-to/troubleshoot.md) and [release preparation for maintainers](docs/site/how-to/release-to-npm.md).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for checkout setup and checks. Repository agents start with [AGENTS.md](AGENTS.md).
Report security issues privately through [SECURITY.md](SECURITY.md).
Teams: setup help and team features, open a [GitHub Discussion](https://github.com/elmokirk/pitbox/discussions).

## License

MIT. See [LICENSE](LICENSE) and [third-party notices](THIRD-PARTY-NOTICES.md).
