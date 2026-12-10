---
title: Check workspace health
description: Diagnose local workspace, installation targets and package health without repairing or downloading anything.
navigation:
  group: How-To
  order: 160
---

# Check workspace health

The Installations page shows the same read-only doctor checks in its Health card; choose Re-check to run them again.

Run these inside your workspace:

```bash
pitbox doctor
pitbox doctor --verbose --json
```

Doctor reports Node, Git and the pinned installer, validates Skills, checks that the registry is readable and current, and checks access to all five installation folders without writing probe files. Missing folders produce a warning with a hint; inaccessible folders and invalid workspaces fail. The MCP (Model Context Protocol) check sends one initialization message through a short stdio subprocess and closes it. No listening server is started. The UI check looks for a built package; it does not launch the UI.

Doctor shows warnings and failures by default. Use `--verbose` for every check, including passing checks, advisory notes and individual validation findings. Each entry in JSON `data.checks` includes `id`, `status`, `message` and `hint`. Any failure returns exit code 1. Warnings alone return 0.

After an upgrade, `pitbox doctor`, `pitbox status` and the Health card flag retired target IDs still listed in your workspace registry or Skill manifests. The check leaves existing copies and settings in place. See [retired targets and changed copies](./troubleshoot.md#sync--deactivate).

## Integration settings

In `pitbox doctor --json`, `data.integration.binding.source` shows how Doctor selected the project. It is `environment` for `PITBOX_PROJECT`, `detected` for a project discovered from the working directory, or `unbound` when Doctor uses global settings. An unbound run includes a **Project not detected** warning with a recovery hint.

`data.integration.effective` maps supported setting keys to their `value`, `source` layer and relative `file` when a file supplied the value. For example, when `preferences.integration.enabled` is false with source `local`, the local settings file restricted the integration. Disabling integration or reminders is a valid configuration and does not make Doctor fail.

If Doctor cannot resolve the project binding or read a settings layer, `data.integration` is `null` and Doctor exits 1. Check `errors` for the code, message, recovery hint and source. Use `pitbox doctor --verbose` to see both effective integration values in text. See [Settings troubleshooting](../reference/settings.md#troubleshooting).

Doctor also checks Git ignore coverage for machine-local state, including backups, requests, settings and logs. It warns above 100 MiB of backups or 10 MiB of operations log. Pack membership remains ignored and private by default; its informational hint explains how an owner can explicitly track it in a private repository. Doctor never changes ignore rules or tracks files.

The installer availability probe is offline with a 15-second timeout. If the pinned installer is absent, `offline: skipped` is a warning. Git and the MCP handshake have five-second timeouts. Only `pitbox doctor --check-updates` opts into an npm latest-version query (ten-second timeout); an unavailable registry remains a warning.

## Troubleshooting

- **Registry stale:** review `pitbox registry build --json`, then run `pitbox registry build --yes`.
- **Registry unreadable:** repair `registry/skills.yaml` and its `product: pitbox` marker, then rebuild. A missing marker is reported as no workspace.
- **Missing ignore coverage:** add the listed paths to your workspace `.gitignore`. Previously tracked files need a separate reviewed index cleanup; ignore rules alone do not untrack them.
- **Large log:** review or archive it first; `pitbox ops clear --yes` clears the operations log.
- **MCP failure:** inspect the Node runtime/package installation. A timeout is a failure, with no background server left running.
- **UI build missing:** install a released package, or build the UI in a source checkout.

## Contributor checks

```bash
npm test
npm run test:e2e
npm run test:stress
PITBOX_STRESS_ENFORCE=1 npm run test:stress
```

The root unit-test include stays `tests/*.test.mjs`. E2E tests use local CLI flows and an offline fake installer. Stress scenarios run sequentially, append ignored JSONL timing records and warn on budgets unless enforcement is explicitly enabled. CI budgets have a four-times multiplier. See `tests/e2e/README.md` and `tests/stress/README.md` in the source checkout for the coverage and fixture maintenance map.

See `tests/repro/README.md` in the source checkout.

Related: [Commands](../reference/commands.md), [Troubleshooting](troubleshoot.md), [Connect agents](connect-agents.md), [Create a workspace](../getting-started/create-a-workspace.md).
