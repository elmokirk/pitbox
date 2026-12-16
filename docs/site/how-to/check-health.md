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

After an upgrade, `pitbox doctor` compares the workspace's operator Skill `pitbox` with the one the installed package ships (`operator-skill`). When they differ, it prints one `pitbox update pitbox --from "<package folder>/examples/skills/pitbox"` command that goes through the normal update preview, backup and restore step; see [Upgrade Pitbox](./upgrade.md#from-010-to-011-one-way). A newer operator Skill than the package ships (an older package installed again) is named as newer, and the printed command is a downgrade.

`opencode-plugin-wrapper` warns when the OpenCode plugin wrapper is the one 0.1.0 wrote, which OpenCode 2.x does not load; see [Upgrade Pitbox](./upgrade.md#troubleshooting-opencode-plugin-wrapper).

In a workspace that is its own Git repository, doctor also checks the [workspace history](../guide/workspace-history.md):

- `skill-files-ignored` warns when installed Skill files (or `skill.yaml`) are named by a `.gitignore` and are not in Git. Pitbox installs these files with the Skill; the next Pitbox write that touches the Skill records them with `git add -f`, or names them with the step. You need no `.gitignore` change.
- `last-commit` checks out the last commit with a scratch index into a scratch folder and validates it, the way `pitbox validate` judges the files on disk. It never reads or changes your Git index or working files. When the last commit does not pass, the warning (never a failure: the files on disk may be fine) lists the first errors and the files on disk that the commit lacks, or `registry/harnesses.yaml` when that file is the cause. When it is safe (no file there in the Git index, no merge or rebase running, at most 30 files), JSON `commands` and the hint hold the `git status`, `git add` and `git commit` commands that record those files, each limited to the named Skill folders. This check checks out every Skill, so it takes longer on a large workspace; no other command runs it.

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
- **Last commit does not pass validate:** inspect the named files with the printed status command. If the commit already includes those files, run `pitbox validate` and fix the reported issue on disk. The next Pitbox write that touches the Skill can record the fix. See [Troubleshooting](../reference/troubleshooting.md#workspace-history-warnings).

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
