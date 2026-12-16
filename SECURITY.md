# Security Policy

## Reporting a vulnerability

Report vulnerabilities privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** (GitHub security advisories). Do not open a public issue.

Include the Pitbox version (`pitbox --version`), your operating system, the steps to reproduce and the impact you expect. We aim to acknowledge a report within a week and will keep you informed until it is resolved.

## Supported versions

Only the latest `0.x` release receives fixes.

## Scope

In scope:

- The `pitbox` CLI, including `ingest-from`, `sync`, `update` and workspace writes.
- The stdio MCP server, including which Skill text it serves and the request queue.
- The approval model: plan references, the interactive confirmation for High findings and request approval (see the trust model).
- The `pitbox ui` loopback server, including its local API and browser request checks.

Out of scope:

- The content of third-party Skills. The scan is a tripwire, not a review; read a source before you ingest it. Installed Skills run with your agent's permissions.
- Vulnerabilities in upstream tools Pitbox calls, such as Git, Node.js, the `skills` installer or an agent harness. Report those to their maintainers.

## Installer and upstream advisories

Pitbox pins `skills@1.11.0`, published on 2026-12-14. It requires `tar ^8.1.5`. On 2026-12-15, `npm audit` of a fresh install of `skills@1.11.0` (`tar` 8.1.x, `yaml` 2.9.1, `nostics` 1.4.0) reported no vulnerabilities; `skills@1.7.4`, the pin of 0.1.0, reported one high (`tar` 7). On the same date, `npm audit --omit=dev` reported zero vulnerabilities in Pitbox's own runtime dependency tree. npm can contact its configured registry to resolve the installer. On 2026-12-15, in an isolated test on Windows 11 with a local Skill, the installer as Pitbox runs it (non-interactive, telemetry opt-outs, `--no-config`) attempted no network connection during add or remove. An interactive upstream add can check `api.github.com` for updates to existing GitHub-sourced lock entries. On 2026-12-15 we compared the published 1.11.0 and 1.7.4 package code.

Residual risk: `npx` fetches the installer and its dependencies at run time. Pitbox checks the installer's name, exact version and entry file, but neither the installer nor its dependencies are pinned by integrity, so `tar` and the other dependency versions float within their declared ranges (`tar` resolved to 8.1.8 and later that day to 8.1.9). Pinning them is an open decision for the owner.

## Workspace trust

The `product: pitbox` workspace marker is a convenience for folder discovery, not
a trust boundary. Only run Pitbox in workspaces you trust; the marker does not
authenticate a folder, its settings or its Skill content.

## What Pitbox never does

- **No telemetry.** Pitbox collects no usage data and sends nothing home. When `sync` calls the upstream `skills` installer, it turns that installer's telemetry off.
- **No network port by default.** The CLI and the MCP server (stdio) open no port and run no background process.
- **No silent writes.** Every command that changes Skill files in your workspace or an agent folder computes a plan first. It writes after a `[y/N]` prompt in a terminal, or with `--yes`, which applies the plan computed in that run; `remove` and `activate` also require the reviewed plan reference. `--yes --expect <plan_ref>` applies only if the plan is still the one you reviewed; agent instructions always use it. Writes that change no Skill file and no agent folder need no plan, for example the scan receipt, queued agent requests, audit reports, the operations log and Pitbox's cache under `.git/pitbox`. One exception applies without a reviewed plan: `pitbox add <source> --install <agent> --yes`, only for one Skill with no High or Medium finding, no name conflict and no folder of the same name in the target.

## Data

- **Stored locally.** Skill files, their provenance, scan receipts, backups, agent requests and the operations log stay on this machine, in the workspace and in the agent folders. Pitbox has no server and no account.
- **Network.** Pitbox uses the network only to fetch a source you name (`add`, `ingest-from`, `update`, and an install-source request you approve), to run the pinned `skills` installer, which `npx` downloads on the first sync, to push a Pack you publish (`pack publish`), and to ask npm for the latest version when you run `pitbox doctor --check-updates`.
- **Text handed to the agent host.** What an MCP call returns (search hits, Skill details) goes to the agent host that called it, and from there to its model provider. The session Skill list (MCP instructions or a plugin reminder) includes short, single-line excerpts from author-written descriptions of active Skills that pass the scan gate. Set `preferences.integration.session_reminder=false` to hide the list.

## Who approves a change

Pitbox binds what is applied, not who applies it. An agent with a shell runs with your user rights (assist mode); the gate for it is your agent host's permission prompt. An agent with only the MCP server queues requests that `pitbox requests approve` applies (request mode). Accepting High scan findings needs an interactive confirmation in a terminal or the local UI; the setting that lets agents accept them needs the same confirmation, in a terminal. That check guards the normal path and naive injected instructions. It sees a terminal, not a person: an agent host that runs commands in a pseudo-terminal can answer the prompt itself, and a process with your rights can preload code that imitates a terminal, write a confirmation token, edit the settings file, delete the local operations log or copy files directly. A backup record is a file in the workspace, so a process that can write there can forge one. `pitbox restore` writes only to workspace Skill folders, configured agent Skill folders, project Skill folders and Pack export folders. For project and Pack copies it refuses network paths, the workspace, the package, agent and system folders, and for Packs also your home folder and hidden folders in it. A Pack restore directly under your home also requires an existing Pack export at the destination. Inside those limits a forged record can still place a Skill into another project's Skill folder or create a new folder elsewhere; check the target that the restore preview names. The full model, with its limits, is in [`docs/site/guide/trust-model.md`](docs/site/guide/trust-model.md).
