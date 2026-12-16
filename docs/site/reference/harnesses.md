---
title: Supported agents
description: Verified global install destinations, shared directories and installer limits for the five supported coding agents.
navigation:
  group: Reference
  order: 20
---

# Supported agents

Pitbox supports Claude Code, Codex, Grok Build, OpenCode and Pi: global skill sync, plus project installs from your workspace (pitbox project).

Choose a target ID with `--target`. The table lists explicit install targets. General agents (`agents`) remains the enabled compatible default for shared readers. `pitbox project` writes the folders in the "Project folder" column; global sync uses the global destination.

In `pitbox project`, `codex`, `opencode`, `pi`, `cursor` and `grok-build` map to `agents`; the global Grok Build target stays `cursor`.

Path sources were checked on 2026-12-15 unless the row says otherwise.

| Agent | Target ID | Global destination | Project folder (`pitbox project`) | Path source |
|---|---|---|---|---|
| General agents | `agents` | `~/.agents/skills` | `.agents/skills` | Shared by Codex, Grok Build, OpenCode and Pi |
| Claude Code | `claude-code` | `~/.claude/skills` | `.claude/skills` | [Claude Code docs](https://code.claude.com/docs/en/skills) |
| Codex | `codex` | `~/.agents/skills` | `.agents/skills` | [Codex docs](https://learn.chatgpt.com/docs/build-skills) |
| Grok Build | `cursor` | `~/.cursor/skills` | `.agents/skills` | [Grok Build docs](https://docs.grok.com/build/agents-window/skills) |
| OpenCode | `opencode` | `~/.config/opencode/skills` | `.agents/skills` | [OpenCode docs](https://opencode.ai/docs/skills/) |
| Pi | `pi` | `~/.pi/agent/skills` | `.agents/skills` | [Pi docs](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/skills.md) (search result, 2026-12-15) |

Claude Code honours a non-empty, trimmed `CLAUDE_CONFIG_DIR` instead of `~/.claude`. OpenCode's own config folder honours a non-empty `XDG_CONFIG_HOME` instead of `~/.config`. The explicit `opencode` target uses that config folder; the upstream installer still serves the shared group. Pitbox uses the same rules for sync, audit and adoption. Relative paths resolve against the caller's original working directory and are passed to the installer as absolute paths. Keep these environment settings and the working directory identical between preview and apply.

## Preview, install and inspect

```bash
pitbox sync your-skill --target opencode,cursor --json
pitbox sync your-skill --target opencode,cursor --yes --expect PLAN_REF --json # replace PLAN_REF with the value printed above
pitbox harness audit --json
pitbox adopt --json
```

Use `data.plan_ref` from the preview. A skill must declare the selected IDs in its manifest's `targets`. Newly ingested or adopted skills and the initial operator Skill declare all five; existing manifests keep their explicit compatibility choices.

General agents is shown as `~/.agents/skills (General agents)` and serves Codex, Grok Build, OpenCode and Pi. `--target codex` maps to `agents` with a note, and `--target grok-build` maps to `cursor`. Own-folder targets are available when their config folder exists. Pitbox creates the Skills subfolder during installation. See [choose install folders](../how-to/install-targets.md) for availability and reviewed replacement.

Remove shared storage with `pitbox deactivate your-skill --harness agents`, or a copy in an agent's own folder with `--harness pi`, `opencode` or `cursor`. Target-scoped removal keeps lifecycle unchanged. Real-path aliases are shared storage and cannot be removed independently.

Shared and Claude Code installations use the pinned installer with `--copy`. Own-folder installations use bounded local copies. The offline installer contract still verifies the installer's universal-folder mapping; per-target CLI tests verify native writes separately.

Cursor's Skills documentation now redirects to docs.grok.com, which calls the product Grok Build and keeps the `.cursor` paths (checked 2026-12-15). According to the same docs, its desktop app (Agents Window) reads `~/.cursor/skills`, the terminal app reads `~/.grok/skills` instead, and both read `~/.agents/skills`. Use General agents to reach both; a `~/.grok/skills` target is planned. Additional reads are informational and do not block sync or removal: [Grok Build](https://docs.grok.com/build/agents-window/skills) also lists `.claude/skills` and `.codex/skills` as compatibility folders (checked 2026-12-15); [OpenCode](https://opencode.ai/docs/skills/) (checked 2026-12-15) also reads `~/.config/opencode/skills` and `~/.claude/skills`. [Pi](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/skills.md) reads `~/.pi/agent/skills` and `~/.agents/skills` according to a search result of 2026-12-15; the file itself was not re-read. Audit lists "also visible to" per Skill; plans say who will load it and removal says who can still read another copy.

Codex `~/.codex/skills` and old OpenCode `~/.opencode/skills` remain legacy locations with manual move hints. The Pi, Grok Build and configured OpenCode own folders are first-class targets. Legacy aliases of managed storage do not count as separate copies; nothing migrates automatically.

## Audit coverage and conflicts

`harness audit` counts folders, not agents: the `COVERAGE` column reads `In 1 of 2 folders` while a declared agent still has no copy, otherwise `2/2 folders`. It counts each printed folder with a usable copy for a declared agent and each folder in state `missing`; a folder that another copy already covers is not counted. JSON carries this as `folders {installed, total}` per Skill, next to `coverage` per storage group and the agents that read each folder in `targets[<id>].visible_to`. A cell in state `missing` reads `Not installed yet`; `INSTALLATION STATES` counts each state on its own. A `LOAD ESTIMATE` section lists, per agent folder, the number of Skills and the sum of their description characters, an estimate of what loads in every agent session (JSON `storage_groups[].load_estimate {skills, description_chars}`, counted in Unicode code points). It does not measure tokens or model behaviour and leaves out project folders and plugins. `storage_groups[]` has one row per physical folder, including each agent's own folder; `harnesses.storage_group_counts` covers the default zone only.

`COVERAGE` counts installed physical destinations against all declared destinations, for example `1/2 targets`. The shared agents folder counts as one target. `DRIFT` contains only content or version differences (`older`, `newer`, `changed`), and is empty for matching content. A UTF-8 BOM or CRLF versus LF line endings does not make a valid Skill divergent.

The status legend explains `partial` (installed in some declared targets), `registry-only` (no managed installation), `ungoverned` (not in the workspace) and `drifted` (at least one installed copy differs from the workspace (shown before partial)).

A divergent selected copy blocks ordinary sync and removal; target-scoped removal leaves other targets untouched. The refusal lists the installed and workspace paths. To keep the workspace version, review and move the installed copy outside its agent folder, then rerun the printed command. To keep a single divergent installed version, preview `pitbox update your-skill`; its plan lists the full source path, changed files and proposed version bump, followed by a ready confirmation command with `--yes --expect`. A newer workspace version, a bundle changed since the last recorded workspace state when the installed bundle still matches that state, or workspace instructions edited since the matching last commit produces a `workspace-newer` warning before replacement. If Pitbox cannot establish that the installed copy is newer, including missing or equal versions, it warns with `content-diverged`. Either warning requires the printed `--expect` reference; text output shows a SKILL.md diff of up to 40 lines, then `... N more lines` if truncated. Several divergent installed copies block automatic source selection: compare them and select a reviewed source explicitly with `--from`, or move unwanted copies outside the scanned agent folders first. Explicit `sync --replace-divergent` can keep the workspace version after review, with `--yes --expect PLAN_REF` on apply and a workspace-local backup first.

## Installer and network limits

The installer is pinned to `skills@1.11.0`. Development installs fetch that exact package once; the path contract test then reads its agent table (`dist/_chunks/discovery.mjs`) as text without executing it or using the network. Pitbox requires Node 22.20+ for all commands; doctor fails below this minimum.

Approved installation invokes `npx` in a private temporary project with a minimal `package.json`, an explicit npm prefix and workspaces disabled. This stops npm walking into parent packages or reading a parent `.npmrc`, even when the temporary-directory parent contains `node_modules`. The user npm config is preserved. A populated cache alone does not guarantee offline execution: npm may contact its registry, and remote skill sources can fetch content. Pitbox supplies `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1` to disable installer usage reporting and security-audit requests. These opt-outs do not disable source downloads. There is no general offline-sync guarantee.

`SKILLS_CLI_SPEC` is ignored unless `PITBOX_DEBUG=1`. `pitbox doctor --json` reports `installer-override-ignored` when an override was ignored. `PITBOX_NPM_CLI_DIR` is likewise debug-only. Doctor reports `npm-cli-override-active` or `npm-cli-override-ignored` in its text output and JSON `warnings[]`. A missing debug entrypoint produces `npm-cli-unavailable`, without crashing doctor. Doctor warns `installer-override-active: executing <spec> instead of skills@1.11.0` for an active installer override. Sync prints the ignored/active override warning too. Debug overrides execute the installer you name; use only a trusted package during debugging and unset both variables afterwards.

MCP (Model Context Protocol) gives agents access to Pitbox tools. `pitbox connect` supports only Claude Code, Codex and OpenCode. Skill sync support for Pi and Grok Build does not add MCP setup for them.

## Troubleshooting

| Symptom | Next step |
|---|---|
| Sync or deactivate reports divergent copies | Compare both printed paths. Follow the refusal to preserve either version; when several divergent sources exist, review them before choosing an update source. |
| Target-specific removal says `shares` | Preview `pitbox deactivate your-skill --harness agents` for the shared group, or `pitbox deactivate your-skill` for all destinations. |
| Audit reports a legacy directory | Compare it with the listed destination; resolve conflicts and move reviewed copies manually. A legacy folder that only aliases a managed destination by real path is not reported. |
| A selected target is incompatible | Review its `targets` declaration before adding that target ID. |
| Installer override has no effect | Check `doctor`; overrides require `PITBOX_DEBUG=1`. |
| A cached installation still accesses the network | Cache availability does not enforce offline mode; inspect npm and source-fetch requirements. |

Related: [Sync skills](../how-to/sync-skills.md), [Skill lifecycle](../guide/skill-lifecycle.md), [Connect agents](../how-to/connect-agents.md), [Troubleshooting](../how-to/troubleshoot.md).

Deactivation removes only the Skill entry in each reviewed physical target, locally. Pitbox removes native copies locally. It backs up installer-owned copies and invokes the installer to maintain their lock entries. Other copies and legacy/read folders remain untouched. A failed removal keeps the lifecycle unchanged. Preview again after repairing a failed action.

The installer can leave `~/.agents/.skill-lock.json` behind after local deactivation. Pitbox removes only the reviewed Skill entries; it does not edit this upstream lockfile or use it as proof that a Skill is present.

Audit counts each storage group once. `AG` is the shared agents folder; `CC` is Claude Code. Reader abbreviations are explained in the legend. Names and versions ending in `~` are shortened for terminal width; use `--json` for full values. Deactivation previews list only occupied destinations and show any lifecycle change separately.
