# Security Policy

## Reporting a vulnerability

Report vulnerabilities privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** (GitHub security advisories). Do not open a public issue.

Include the Pitbox version (`pitbox --version`), your operating system, the steps to reproduce and the impact you expect. We aim to acknowledge a report within a week and will keep you informed until it is resolved.

## Supported versions

Only the latest `0.x` release receives fixes.

## Scope

In scope:

- The `pitbox` CLI, including `ingest-from`, `sync`, `update` and workspace writes.
- The stdio MCP server.
- The `pitbox ui` loopback server, including its local API and browser request checks.

Out of scope:

- The content of third-party Skills. The scan is a tripwire, not a review; read a source before you ingest it. Installed Skills run with your agent's permissions.
- Vulnerabilities in upstream tools Pitbox calls, such as Git, Node.js, the `skills` installer or an agent harness. Report those to their maintainers.

## Known upstream advisories

- `tar` 7.x (16 advisories, fixed in `tar` 8.0.2, checked 2026-12-04): reached through the `skills` installer that `pitbox sync` runs (`npx skills@1.7.4`); `skills` up to 1.10.1 still depends on `tar` 7. `skills` extracts archives only for downloaded sources; Pitbox passes local workspace folders, so this code path is not used by Pitbox. The `@pitbox/cli` package itself has no vulnerable runtime dependency (`npm audit --omit=dev`). Pitbox will raise the pinned `skills` version once a release depends on a fixed `tar`.

## Workspace trust

The `product: pitbox` workspace marker is a convenience for folder discovery, not
a trust boundary. Only run Pitbox in workspaces you trust; the marker does not
authenticate a folder, its settings or its Skill content.

## What Pitbox never does

- **No telemetry.** Pitbox collects no usage data and sends nothing home. When `sync` calls the upstream `skills` installer, it turns that installer's telemetry off.
- **No network port by default.** The CLI and the MCP server (stdio) open no port and run no background process.
- **No unconfirmed writes.** Every command that changes your workspace or a harness shows a plan first and writes only after confirmation or `--yes`. Agents using the MCP server can only queue requests; a person reviews and runs the change.
