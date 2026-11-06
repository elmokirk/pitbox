# Contributing to Pitbox

Thanks for helping. Small, focused changes are the easiest to review and merge.

## Setup

Requirements: Node.js 22.20+, Git.

```bash
git clone https://github.com/elmokirk/pitbox.git
cd pitbox
npm ci
npm ci --prefix ui
npm link
pitbox --help
```

`npm link` installs the global command shim and makes the `pitbox` command run your checkout. To try a change end to end, create a throwaway workspace outside the repo with `pitbox init ../scratch-skills --yes`.

Verify the selected shim with `Get-Command pitbox -All` and `pitbox --version`.
Source edits are immediately visible through the link.

## Checks

Root tests import UI handlers, so install both dependency sets above. UI checks run on Node 22, matching CI.

Run these checks before you open a pull request:

```bash
npm test          # vitest run
npm run lint      # eslint scripts tests plugins
npm run lint --prefix ui
npm run typecheck --prefix ui
npm run test --prefix ui
npm run build --prefix ui
```

Tests check external behavior: CLI output, `--json` envelopes, exit codes and files on disk. A bug fix comes with a test that fails without the fix. Tests use temporary directories and temporary harness homes; they never touch your real harness folders.

## Rules

- **Docs first.** A new or changed command, flag or MCP tool is documented in the same pull request: a page under `docs/site/` (with the frontmatter used by the other pages) and a link from `docs/site/index.md`. `tests/docs-site.test.mjs` checks frontmatter and links.
- **JSON contract.** `--json` output follows [the JSON contract](docs/site/reference/json-contract.md). A breaking change to the envelope or a `stable` command needs a [CHANGELOG](CHANGELOG.md) entry.
- **Plan before write.** Every command that writes shows a plan first and needs confirmation or `--yes`.
- **Claims.** Docs make no claim that a test or a reproducible measurement does not back. `tests/claims-policy.test.mjs` blocks known overclaims.
- **Placeholders.** Examples use `your-skill`, `your-library` and `your-workspace`, never real names, paths or handles.
- **No new runtime dependency** without discussing it in an issue first.

## Coding agents

If an agent works on this repository, point it to [AGENTS.md](AGENTS.md). It lists the layout, the checks and the rules above in a form agents follow.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/): `feat(cli): ...`, `fix(sync): ...`, `docs: ...`, `test: ...`, `refactor: ...`.
- One concern per pull request. Describe what changed, why, and how you tested it.
- Open an issue first for larger changes, so we can agree on the approach before you write the code.

## Reporting

Bugs and ideas: open an issue with the matching template. Security problems: follow [SECURITY.md](SECURITY.md) and do not open a public issue.
