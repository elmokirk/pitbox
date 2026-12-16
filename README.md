<p align="center">
  <img src="docs/assets/pitbox-mark.svg" width="64" height="64" alt="Pitbox cube logo">
</p>
<h1 align="center">Pitbox</h1>
<p align="center"><strong>All your Skills. One home. Every agent.</strong></p>

Pitbox gives reviewed Skills a home you own and lets you carry them across coding agents. Reviewed: scanned and activated with your rights, possibly by an agent. Developers using two or more coding agents can keep one source, review changes before installation and compare installed copies.

A Skill is a folder containing `SKILL.md` instructions for an agent. A workspace is your Git-backed collection of reviewed Skills. The scan is a tripwire, not a review; read a source before you ingest it. It cannot prove a Skill is safe or useful.

- **Nothing gets lost.** Before Pitbox deletes or replaces a Skill folder, it saves it in [Git history](docs/site/guide/workspace-history.md) (on in new workspaces; `pitbox doctor` warns when off) or a verified backup, which [rotates](docs/site/how-to/restore-a-backup.md), and prints the restore command.
- **Pitbox checks what is applied, not who applies it.** Every change is computed as a plan first, and `--expect` applies only the plan you saw. By default, accepting High scan findings needs an interactive confirmation. An agent with a shell has your rights; your agent host's permission prompt is the gate. See the [trust model](docs/site/guide/trust-model.md).
- **Load few, find the rest.** Install frequently used Skills. Connected agents see up to eight more at session start. Ask them to search for others. Skills with scripts need an install.

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <a href="#quickstart"><img src="https://img.shields.io/badge/node-%3E%3D22.20-green" alt="Node 22.20 or newer"></a>
  <a href="docs/site/getting-started/installation.md"><img src="https://img.shields.io/badge/runtime%20deps-2-blue" alt="2 direct CLI runtime dependencies"></a>
</p>

<!-- Owner: after publication, add these badges:
[![npm version](https://img.shields.io/npm/v/@pitbox/cli)](https://www.npmjs.com/package/@pitbox/cli)
[![CI](https://github.com/elmokirk/pitbox/actions/workflows/ci.yml/badge.svg)](https://github.com/elmokirk/pitbox/actions/workflows/ci.yml)
-->

<p align="center">
  <a href="docs/assets/pitbox-hero.mp4"><img src="docs/assets/pitbox-hero-poster.png" width="462" height="260" alt="Frame from the Pitbox launch film"></a><br>
  <a href="docs/assets/pitbox-hero.mp4"><strong>Watch the launch film</strong></a><br>
  <sub>Recorded with 0.1.0: no Copilot, Cursor is now Grok Build, the grouping column says Bundle, the scan is a tripwire.</sub>
</p>

## Why Pitbox

Claude, ChatGPT with Codex, and GitHub Copilot distribute Skills to organizations inside their own products; claude.ai can require a review first (vendor docs, checked 2026-12-15). Pitbox keeps one reviewed source on your machine for agents of different vendors.

One agent and a handful of Skills? [`npx skills`](https://github.com/vercel-labs/skills) (1.11.0, checked 2026-12-15) installs into multiple agents and can list, check, update and remove Skills. Pitbox pins skills at 1.11.0 with a reviewed snapshot per Skill and adds a reviewed Git source, plan-bound approvals and drift comparisons. See [Why Pitbox](docs/site/guide/why-pitbox.md).

## Quickstart

You need Node 22.20+ and npm; Git is recommended for workspace history. Add one Skill to one agent, then compare:

```bash
npm install --global @pitbox/cli
pitbox init --yes
pitbox add anthropics/skills/frontend-design --install claude-code
pitbox add anthropics/skills/frontend-design --install claude-code --yes
pitbox harness audit --skill frontend-design
```

`init` creates `~/pitbox`, a Git repository when Git is installed. The first `add` previews the scan and target folders; the second applies, only for one Skill without High or Medium findings. The audit shows **In sync**. Codex, Grok Build, OpenCode and Pi share one folder: `--install agents`.

Now edit `~/.claude/skills/frontend-design/SKILL.md` and keep that edit:

```bash
pitbox harness audit --skill frontend-design
pitbox diff frontend-design --target claude-code
pitbox update frontend-design --from claude-code
```

The audit says **Diverged from workspace**, `diff` shows the lines, and `update` previews taking that copy in; run its `Next:` line. Its `pitbox restore` line for `skills/active/...` brings the original back. Later updates never replace it without asking.

## Next steps

- [Adopt Skills you have](docs/site/reference/adoption-selection.md), [add a whole Source](docs/site/how-to/install-a-whole-source.md), let an [agent set up Pitbox](docs/site/how-to/agent-setup.md) or [share a Pack](docs/site/how-to/publish-a-pack.md).

Stable commands carry the compatibility promise: `init`, `ingest-from`, `add`, `remove`, `restore`, `validate`, `sync`, `status`, `inbox`, `doctor`, `connect`, `diff`, `harness` and `update`. Everything else may change; see `pitbox help all`.

## Connect your agents

[`pitbox connect codex`](docs/site/how-to/connect-agents.md) registers the MCP server (also Claude Code, OpenCode), or use [plugins](docs/site/how-to/install-plugins.md). In request mode the agent has only the eight MCP tools: it searches, reads reviewed Skills and queues requests that `pitbox requests approve <id>` applies. In assist mode it has a shell and runs `pitbox` itself.

## What 0.1.1 does not do

- No measurement of Skill quality.
- No team access.
- No project list; plugins and project Skills are outside the global audit.
- One workspace per machine for global agent folders ([workspaces](docs/site/guide/workspaces.md)).
- The approval check sees a terminal, not a person.
- First sync needs network (pinned installer).
- Update Pitbox-managed Skills with [`pitbox sync`](docs/site/how-to/installer-updates.md), not `npx skills update`.

## Documentation

[Docs home](docs/site/index.md), [commands](docs/site/reference/commands.md), [upgrade](docs/site/how-to/upgrade.md), [troubleshooting](docs/site/how-to/troubleshoot.md), [roadmap](docs/site/roadmap.md), [changelog](CHANGELOG.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md); report security issues privately through [SECURITY.md](SECURITY.md).
Teams: let's talk in a [GitHub Discussion](https://github.com/elmokirk/pitbox/discussions).

## License

MIT. See [LICENSE](LICENSE) and [third-party notices](THIRD-PARTY-NOTICES.md).
