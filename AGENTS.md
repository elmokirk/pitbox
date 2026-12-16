# Agent instructions for the Pitbox repository

This file is for coding agents that change Pitbox itself. To operate Pitbox in a user's workspace, use the `pitbox` operator Skill in `examples/skills/pitbox/` and `pitbox --help`.

Read [CONTEXT.md](CONTEXT.md) (glossary) and [CONTRIBUTING.md](CONTRIBUTING.md) before your first change.

## Layout

| Path | Content |
|---|---|
| `scripts/skillctl.mjs` | CLI entry point and command router (`pitbox`) |
| `scripts/commands/` | One module per command family (`ingest`, `sync`, `update`, `adopt`, `lifecycle`, `harness`, `registry`, `init`, `export`, `lab`, `git` and others) |
| `scripts/lib/` | Shared modules; `scripts/lib/cli/core.mjs` (workspace root, options, plan/confirm) and `scripts/lib/cli/help.mjs` (help text and stability tiers) |
| `scripts/mcp-server.mjs` | stdio MCP server: registry search, Skill details and a request queue; it never installs or changes Skills |
| `scripts/templates/`, `schemas/` | `skill.yaml` template and JSON schemas |
| `registry/*.yaml` | Package default for harnesses |
| `examples/skills/` | Example Skills; `init` copies the `pitbox` operator Skill into new workspaces |
| `docs/site/` | User documentation (getting started, guide, how-to, reference) |
| `docs/product/` | Feature map and layer contract |
| `tests/` | Vitest suites; `tests/fixtures/` builds temporary workspaces |

## Checks

```bash
npm ci
npm test          # vitest run
npm run lint      # eslint scripts tests plugins
npm run test:e2e  # offline CLI/MCP user flows
npm run test:stress # sequential generated fixtures, timing budgets warn by default
```

Run these checks before you hand back a change. Run the CLI from a checkout with `node scripts/skillctl.mjs <command>`. To try a change end to end, create a throwaway workspace outside the repository with `node scripts/skillctl.mjs init <temp-path> --yes` and run commands from inside it.

Every new CLI feature must add or extend a scenario row in `tests/stress/README.md` and its executable scenario, plus an E2E step in `tests/e2e/`, as part of its Definition of Done. Run E2E and the relevant stress scenarios before handing back the feature. Budgets warn by default; `PITBOX_STRESS_ENFORCE=1` makes an overrun fail. Functional failures always fail. CI and publication changes still require the owner's approval before shipping.

## Product vs. user workspace

Pitbox has two layers. Keep them apart.

- **Product (L1):** this repository. Code, docs, package defaults, example Skills and tests.
- **User workspace (L2):** what `pitbox init` creates on a user's machine: `skills/`, `registry/skills.yaml`, settings, the operations log, install status, ingest inputs. It is the user's data.

Rules:

1. Product files never contain workspace data: no real Skill names, personal paths, handles, e-mail addresses or settings values. Docs and examples use `your-skill`, `your-bundle` and `your-workspace`.
2. Do not commit a `skills/`, `ingest/` or `private/` folder, `registry/skills.yaml` or other workspace state to this repository.
3. Package defaults in `registry/` are read-only fallbacks. A workspace may hold its own copies, which take precedence.
4. Ask of every change: would this file be correct in a clean install for a stranger?

Details: [docs/product/LAYER-CONTRACT.md](docs/product/LAYER-CONTRACT.md).

## Conventions

- **The JSON contract is the API.** Every `--json` output uses the envelope in [docs/site/reference/json-contract.md](docs/site/reference/json-contract.md) (`schema_version`, `ok`, `plan`, `actions`, `errors`, `warnings`, `data`, exit codes, `plan_ref`). The MCP server and any UI read that envelope. A breaking change to the envelope or a `stable` command needs a [CHANGELOG](CHANGELOG.md) entry.
- **Plan before write.** A command that writes shows its plan first and writes only after confirmation or `--yes`. With `--json` and without `--yes` it writes nothing. Never weaken this.
- **Stability tiers.** Every top-level command has a tier in `scripts/lib/cli/help.mjs` (`stable`, `advanced`, `experimental`). `tests/command-tiers.test.mjs` fails on a routed command without a tier. The stable commands are `init`, `ingest-from`, `add`, `remove`, `restore`, `validate`, `sync`, `status`, `inbox`, `doctor`, `connect`, `diff`, `harness` and `update`.
- **Feature map.** A new route in `scripts/skillctl.mjs` needs a row in `docs/product/FEATURE-MAPPING.md`; `tests/feature-mapping.test.mjs` checks it.
- **Docs in the same change.** A new or changed command, flag or MCP tool gets a page or section under `docs/site/` with the frontmatter the other pages use (`title`, `description`, `navigation.group`, `navigation.order`) and a link from `docs/site/index.md`. `tests/docs-site.test.mjs` checks frontmatter and local links.
- **Claims.** Docs claim only what a test or a reproducible measurement backs. `tests/claims-policy.test.mjs` blocks known overclaims. Never claim that Pitbox vets third-party Skill content or measures triggering.
- **Tests check behavior.** Drive the CLI through `--json` and assert output, exit codes and files on disk. Use temporary workspaces and set `HOME`/`USERPROFILE` to a temporary folder so no test touches real harness folders. A bug fix comes with a test that fails without it.
- **Local port only on request, no telemetry.** Only `pitbox ui` opens a loopback port; Ctrl+C stops it. Pitbox sends no usage data. Calls to the upstream `skills` installer keep `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1`.
- **Dependencies.** The runtime depends only on `yaml` and `@clack/prompts`. Do not add a runtime dependency without an agreed issue.
- **Commits.** Conventional Commits (`feat(cli): ...`, `fix(sync): ...`, `docs: ...`, `test: ...`), one concern per change.
