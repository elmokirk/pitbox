---
name: pitbox-docs
description: "Maintain Pitbox product documentation as part of every change: updates docs/site (getting started, guides, reference, how-to) and the changelog in step with the implementation, keeps pages Markdown-native, and flags drift between docs and CLI reality. Use when changing Pitbox itself (new or changed commands, flags, defaults, JSON output, concepts) and for documentation updates."
metadata:
  author: pitbox
  version: 1.0.0
  pitbox_schema_version: "1"
---

# Pitbox Docs

Documentation skill for contributors to the Pitbox product. Docs are part of the Definition of Done, not an afterthought.

## 1. Contract: where docs live

- User documentation lives in `docs/site/`: `getting-started/` (install, first workspace), `guide/` (concepts), `reference/` (commands, JSON contract, settings, MCP tools) and `how-to/` (tasks). `docs/site/index.md` lists every page.
- Pages stay Markdown-native: frontmatter with `title`, `description` and `navigation` (`group`, `order`), relative Markdown links, no HTML blobs, no generated artifacts.
- Examples use placeholders (`your-workspace`, `your-skill`, `your-library`), never real names, handles or paths.
- Never hand-edit generated files (`registry/skills.yaml`, `REPO_MAP.md`, `registry/install-status.json`); document the command that regenerates them instead.

## 2. Per-change Definition of Done

- When a command changes (new command, changed flags, defaults or behavior), update `docs/site/reference/commands.md` and the how-to page that uses it in the same change.
- When `--json` output changes, update `docs/site/reference/json-contract.md`; a breaking change also needs a changelog entry.
- When a concept changes (lifecycle, targets, publication, registry model), update the matching page in `docs/site/guide/`.
- Add a user-facing line to `CHANGELOG.md` for every behavior change.
- Run `pitbox validate` and the test suite before declaring the change done; a docs change never leaves the workspace invalid.

## 3. Claims stay honest

- Describe what the CLI does today. Planned work is marked as planned (see `docs/site/capabilities.md`), never described as available.
- Do not claim measured trigger accuracy or security vetting of third-party Skills.

## 4. Drift: docs vs CLI reality

- When docs contradict actual CLI behavior (command missing, flag renamed, default changed), check `pitbox <command> --help` and the code, then fix the doc in the same pass when the CLI is correct.
- When the fix needs a product decision first, open an issue that states: what the docs claim, what the CLI does, and which page needs the update.
