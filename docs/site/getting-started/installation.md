---
title: Installation
description: Install Pitbox from npm and create your workspace.
navigation:
  group: Getting Started
  order: 10
---

# Installation

Install Pitbox from npm, then create your workspace. You need Node.js 22.20+ and npm. Git enables workspace history.

## Install from npm

```bash
npm install --global @pitbox/cli
pitbox --version
```

For a coding agent setting up Pitbox for its user, follow [Agent setup: start here](../how-to/agent-setup.md).

The first sync needs network to fetch the pinned `skills@1.11.0` installer through npx. Local workspace operations work offline. Later syncs may contact npm; remote imports, source updates and explicit update checks need network.

Python is not required for the shipped CLI, MCP server or bundled UI. Paths with spaces or non-ASCII characters, such as a user folder named `Jörg`, work; see [Paths with non-ASCII characters](../how-to/non-ascii-paths.md). Upgrading from 0.1.0? Read [Upgrade](../how-to/upgrade.md) first: the upgrade is one way. CI targets Node 22 and 24 on Windows, Linux and macOS; manual testing has been on Windows 11. Check the reviewed commit's CI results for its actual test status. See [supported agents](../reference/harnesses.md) for the five global Skill-sync integrations; Hermes has a plugin and manual MCP setup, without a dedicated Skill-sync adapter in v0.1.

Pitbox commits into the workspace after each write. Configure Git once with your own identity; without one, Pitbox uses a local fallback identity and says so:

```bash
git config --global user.name "Your Name"
git config --global user.email "<your-email>"
```

Check them with `node --version`, `npm --version` and `git --version`.

The CLI has exactly two direct runtime dependencies: `@clack/prompts` and `yaml`. The optional UI is bundled with [third-party code](../../../THIRD-PARTY-NOTICES.md); the pinned `skills@1.11.0` installer is a separate tool invoked during sync.

## Create your workspace

```bash
pitbox init --yes
pitbox doctor
```

`init` defaults to `~/pitbox` (or `PITBOX_ROOT` when it is set) and records the new workspace as the default, so Pitbox finds it from any folder. Without `--yes`, it shows the plan and asks in a terminal, where you can also edit the path. To choose another folder, use `pitbox init ./my-skills`.
For scripts, preview with `pitbox init --json`, then use `pitbox init --yes --json`
when you are ready to create it.

`doctor` checks your workspace and local tools without network access. It shows
the pinned installer version. To compare it with npm latest, explicitly run
`pitbox doctor --check-updates`. The pin moves with Pitbox releases; update
Pitbox when it is behind.

The CLI finds your workspace through `PITBOX_ROOT` (which must be a marked workspace), a marked parent folder,
[the default workspace](../guide/workspaces.md#how-pitbox-finds-a-workspace) recorded by `pitbox init`, or a marked `~/pitbox`, in that order. To work on Pitbox itself from a checkout,
follow [Contributing](../../../CONTRIBUTING.md).

## Next steps

- [Create a workspace](./create-a-workspace.md) for the generated files and path rules.
- [Quickstart](./quickstart.md) for adding your first Skill to Inbox.
- [Core concepts](../guide/core-concepts.md) for the registry model.
- [Troubleshooting](../how-to/troubleshoot.md) for setup errors.

## Maintainers: pre-release installation

This section is for maintainers testing an unpublished release. Users install from npm above.

### Install a reviewed local archive before npm publication

For an unpublished candidate, use the exact local `.tgz` archive supplied by the maintainer, together with its source commit, package version and SHA-256 checksum. Installing the registry name before publication does not select that candidate.

Open a fresh terminal in the folder containing your reviewed artifacts. Replace the example archive path below with the supplied local path. First print its SHA-256 checksum and compare it with the maintainer's recorded value; stop if they differ:

```bash
node --input-type=module -e "import fs from 'node:fs'; import {createHash} from 'node:crypto'; console.log(createHash('sha256').update(fs.readFileSync(process.argv[1])).digest('hex'))" "./artifacts/pitbox-cli-0.1.1.tgz"
```

After the checksum matches, install that same archive. Use `--ignore-scripts` to
skip npm lifecycle scripts during installation; the reviewed archive already
contains the built UI, so it does not need an install-time rebuild:

```bash
npm install --global --ignore-scripts "./artifacts/pitbox-cli-0.1.1.tgz"
pitbox --version
```

Check that the version matches the handoff. Use `Get-Command pitbox -All` in PowerShell or `command -v pitbox` in bash/zsh to confirm that your terminal uses the new installation rather than an older checkout link. The archive includes the built UI; this install does not rebuild it. npm may still fetch the CLI's dependencies.

A source clone alone is not the reviewed archive. Maintainers follow [Release to npm](../how-to/release-to-npm.md) to prepare and test it: locked root and UI dependencies, the prepack UI build, reviewed third-party notices, protected deny-term input, leak scan and the package gate are prerequisites. Running `npm pack` alone from an arbitrary checkout is not this acceptance path. Continue with [Create your workspace](#create-your-workspace) above after installing the archive.
