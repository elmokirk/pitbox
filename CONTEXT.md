# Pitbox glossary

Canonical terms for code, CLI output and docs. If a concept is missing here, add it in the same change that introduces it.

## Workspace

### `workspace root`
The folder that holds a user's Pitbox workspace: Skills, registry and settings. Resolved from `PITBOX_ROOT` (must be a workspace with `product: pitbox` in `registry/skills.yaml`; invalid overrides fail), otherwise by searching upward for that marker, then trying marked `~/pitbox`. `pitbox init [path]` creates one, defaulting to `~/pitbox`. The installed package folder is never a workspace root.

### `package defaults`
The read-only harness and library definitions shipped inside the package (`registry/*.yaml`). A workspace may hold its own copies, which take precedence.

### Registry
`registry/skills.yaml` in the workspace, generated from the Skill folders by `pitbox registry build`. It is the source of truth for which Skills exist and in which version.

## Skills

### Skill
One folder with a `SKILL.md` (what the agent reads) and a `skill.yaml` (Pitbox metadata: version, lifecycle, provenance, targets).

### `category`
The storage folder of a Skill, one of seven: `business`, `creative`, `engineering`, `knowledge`, `meta`, `pm`, `productivity`. Every Skill has exactly one. A category is not a library and does not install as a unit.

### `library`
An installable bundle: a root Skill whose `SKILL.md` routes to member Skills, installed as one unit. `library: <name>` in a member's `skill.yaml` names its bundle, or is `null`. `pitbox library list` shows libraries.

### `family`
An origin group of Skills without a router, for example all Skills ingested from one repository. Families help filtering and provenance; they never install as a unit.

### Lifecycle
`in-progress` (staged, never installed) → `active` (can be synced) → `deprecated`. `ingest-from` stages Skills as `in-progress`; `activate` promotes a reviewed Skill. Deactivating a Skill removes its installations and keeps it in the registry.

### Provenance
Where a Skill came from: `layer` (`internal`, `external`, `official`), `origin` (for example `github`, `zip`, `directory`, `harness-adoption`), `origin_url`, `origin_ref` (commit) and `ingested_at`, all in `skill.yaml`.

## Harnesses

### Harness
An agent runtime with a Skills folder, for example Claude Code, GitHub Copilot, Codex, Cursor, OpenCode and Pi. Identified by id in `registry/harnesses.yaml`. Harness copies are projections of the registry; they can drift, and `pitbox harness audit` shows where.

### Install folder
The folder a harness loads Skills from. Claude Code uses `~/.claude/skills`. Claude Code has its own folder; Codex, Cursor, GitHub Copilot, OpenCode and Pi share ~/.agents/skills, so Pitbox switches them on and off together. Pi reads General agents (`~/.agents/skills`) natively; its own folder is optional and only for Pi-only Skills; see [Shared folder or the agent's own folder](../../site/how-to/install-targets.md#shared-folder-or-the-agents-own-folder).

### Agent
A coding agent that uses Pitbox through the MCP server. A harness hosts agents; agents only queue requests, a person approves and runs them.

## Governance

### `publication`
An internal axis for how ready a Skill is to leave the machine: `private`, `eligible`, `published`. Review provenance and privacy before sharing.

## Contract and release

### Plan and `plan_ref`
Every writing command first shows a plan. Commands that accept `--expect` (for example `ingest-from`, `activate`, `sync-all`) also return a `plan_ref` hash of that plan; `--expect <plan_ref> --yes` runs exactly that plan or refuses if the state changed.

### `stability tier`
Every command is `stable`, `advanced` or `experimental`, shown in `pitbox --help`. Only `stable` commands carry the compatibility promise. See `docs/site/reference/json-contract.md`.

### `product export`
The allowlist-based copy of the product into a separate folder, followed by a leak scan. It produces the public repository tree.

### `publish gate`
The test that installs the packed package into an empty temporary folder and drives the golden path through `--json`. Passing on Windows, macOS and Linux is the release condition.

Supported: Claude Code, GitHub Copilot, Codex, Cursor, OpenCode and Pi: global skill sync; project scope follows in v0.2.

## Pack
A private named list of explicit Skill members in `registry/packs.yaml`, or its export as a standalone repository. Exported Packs can be installed without Pitbox; a Pack is not a router-based library.

## Inbox
The local UI view for staging imported sources and reviewing agent requests. Approval records a decision; ingestion or sync is a separate action.

## Drift
An observed difference between an installed Skill copy and its canonical workspace bundle. Target coverage describes where a Skill is installed and is separate from content drift.
