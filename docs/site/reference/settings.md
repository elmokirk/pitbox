---
title: Settings
description: Inspect and change global and project Pitbox settings.
navigation:
  group: Reference
  order: 40
---

# Settings

`pitbox settings show` prints the raw global settings. Use `pitbox settings show --effective` to see the values in effect, their source layer and any warnings.

| Layer | File |
|---|---|
| Default | Built into Pitbox |
| Global | `registry/pitbox.settings.json` in your Pitbox workspace |
| Project | `.pitbox/settings.json` in your project |
| Local | `.pitbox/settings.local.json` in your project |

Files use `schema_version: 1`. The project and local layers accept only the two integration booleans. A false value at any layer stays false. Pitbox ignores other project and local settings and reports a warning.

The CLI uses `--project-dir` first, then `PITBOX_PROJECT`, then the nearest real `.pitbox` directory within your home. The local MCP server uses `PITBOX_PROJECT` from its registration.

## Example settings

```jsonc
{
  "schema_version": 1,
  "preferences": {
    "integration": {"enabled": true, "session_reminder": true},
    "ingest": {
      "prefix_with_bundle_name": true,
      "auto_bundle_root": true, // reserved; settings set refuses this key
      "internal_drop_folder": true // reserved; settings set refuses this key
    },
    "sync": {
      "default_scope": "user", // reserved; settings set refuses this key
      "skills_base_dir": "" // reserved; settings set refuses this key
    },
    "requests": {
      "rate_limit_per_agent": 5,
      "rate_limit_global": 20
    },
    "propose": {
      "rate_limit_per_agent": 5,
      "rate_limit_global": 20,
      "ttl_days": 7
    }
  }
}
```

Reserved keys may remain in older files; the comments above mark them for reference. `settings set` never writes them. Remove comments if copying this JSONC example into a JSON file.

## Key reference

### `integration`

| Key | Default | Effect |
|---|---|---|
| `enabled` | `true` | False blocks Pitbox agent tools and suppresses reminders. |
| `session_reminder` | `true` | False hides the list of unloaded Skills from MCP instructions and plugin reminders. Fixed MCP instructions and tools stay available when integration is enabled. |

### `history`

| Key | Default | Effect |
|---|---|---|
| `auto_commit` | `true` for workspaces created by 0.1.1, `false` for existing workspaces | Each write command commits exactly the paths it wrote, when the workspace is its own Git repository. Workspace scope. See [Workspace history](../guide/workspace-history.md). |

### `approval`

| Key | Default | Effect |
|---|---|---|
| `high_findings` | `interactive` | Who may accept High scan findings. `interactive`: only a confirmation in a terminal or the local app counts; a non-interactive call fails with `owner-confirmation-required`. `agent`: the 0.1.0 behaviour, a non-interactive call may accept them. Workspace scope; a project or local file may only restrict it to `interactive`, and only while the project is bound. |

Setting `high_findings` to `agent` needs the same interactive confirmation in a terminal; a non-interactive call fails with `owner-confirmation-required`, leaves the file unchanged and names no command in its hint, so an agent that follows the output does not offer the switch. Going back to `interactive` needs no interactive confirmation, only the normal settings plan (`--yes --expect`). The check sees a terminal, not a person: an agent host that runs commands in a pseudo-terminal can answer it, and a process with your rights can edit the settings file. See the [trust model](../guide/trust-model.md).

### Planned settings

`settings set` rejects `preferences.discovery.suggestions` (planned range 0 to 10, default 3, with 0 disabling suggestions), `preferences.discovery.min_score`, `preferences.usage.enabled` (planned default false) and `preferences.install_guard` (planned values `off`, `warn`, `block`).

### `ingest`

| Key | Default | What |
|---|---|---|
| `prefix_with_bundle_name` | `false` | Prints a note at import suggesting a name prefix for a Bundle with nested Skills. Display only. |
| `auto_bundle_root` | `true` | Reserved; not currently read by the CLI. `settings set` refuses it. |
| `internal_drop_folder` | `true` | Reserved; not currently read by the CLI. `settings set` refuses it. |

### `sync`

| Key | Default | What |
|---|---|---|
| `default_scope` | `"user"` | Reserved; current sync uses the pinned installer's user/global scope. `settings set` refuses it. |
| `skills_base_dir` | `""` | Reserved for a later install-layout feature; `settings set` refuses it because it does not affect the current installer destination. |

v0.1 always uses `--copy`. The removed `preferences.sync.link_kind` setting is ignored; doctor warns once per run when it is present. Delete the obsolete key. Linking is on the [roadmap](../roadmap.md) for a later release.

### `scan`

| Key | Default | What |
|---|---|---|
| `strict` | `false` | Block unaccepted High findings before intake and strict update. Require a current scan receipt before sync. Activation and installation always block unaccepted High findings. Proposal approval blocks high findings even without strict mode, unless reviewed with an explicit findings reason. Accepts `true` or `false`. `--strict` enables blocking and `--no-strict` overrides the workspace default for one invocation. |

```bash
pitbox settings set preferences.scan.strict true --json
pitbox settings set preferences.scan.strict true --yes --json
```

See [Security scan](../guide/security-scan.md) for rules, scan receipts and false positives.

### `requests`

Lifecycle and sync requests share these limits, independently of proposals:

| Key | Default | What |
|---|---|---|
| `rate_limit_per_agent` | `5` | Requests per unauthenticated label per UTC day, including decided requests; whole numbers 1–100 |
| `rate_limit_global` | `20` | Requests across labels per UTC day, including decided requests; whole numbers 1–1000 |

At most 50 requests may remain pending. Preview a change with `pitbox settings set preferences.requests.rate_limit_global 30 --json`, then repeat with `--yes` after review. Deciding a request frees a pending slot without resetting its daily count.

### `propose`

| Key | Default | What |
|---|---|---|
| `rate_limit_per_agent` | `5` | Max proposals per unauthenticated label per UTC day, including decided requests; accepts whole numbers 1–100 |
| `rate_limit_global` | `20` | Max proposals across all labels per UTC day, including decided requests; accepts whole numbers 1-1000 |
| `ttl_days` | `7` | Days until a pending proposal expires (stale → deniable via `requests dedupe`); accepts whole numbers 1–365 |

The server also refuses new proposals while 50 unresolved proposal files exist. Decisions free pending slots; they do not reset daily limits.

## How to change

```bash
pitbox settings set preferences.propose.rate_limit_per_agent 10 --yes
pitbox settings show
```

Global changes are recorded in `pitbox ops log`.
`settings set` accepts only keys with current runtime behavior. It rejects unknown or reserved paths and invalid values before writing. Preview with `--check` to print the apply command or with `--json` to read the plan reference. For project and local changes applied with `--yes`, pass `--expect` with the preview's `data.plan_ref`. Pitbox adds a project-root Git ignore rule before it writes the local settings file.

## Troubleshooting

- **Project not detected**. Set `PITBOX_PROJECT` in the agent registration or use `--project-dir` with the local CLI. With no binding, Pitbox applies global settings.
| Error code | Recovery |
|---|---|
| `invalid-project-binding` | Use an existing project directory with `--project-dir`, or correct `PITBOX_PROJECT` in the trusted agent registration. Use a real directory without symbolic links or junctions. |
| `invalid-manifest` | Run `pitbox doctor --json` to identify the layer in `errors[].source`. Repair the file named in the error as a regular version 1 JSON file, with JSON booleans for integration settings. Run Doctor again. |
| `invalid-settings-input` | Check the key, value and allowed scope in this reference. Use one of the two integration keys for project or local scope. Preview the corrected command. |
| `settings-confirmation-required` | Review the printed plan. Confirm in a terminal, or repeat with `--yes` and the plan reference passed to `--expect`. |
| `settings-plan-changed` | Preview again and review the new plan. For a project or local write with `--yes`, pass the new preview's `data.plan_ref` to `--expect`. |
| `settings-busy` | Wait for the active settings write to finish and preview again. If it persists, check that the workspace's `private/local` directory is writable. |
| `settings-write-failed` | Check that the target directory and files are writable and that no relevant entry is a link. For local writes, inspect the project's `.gitignore` as well. Preview again to see any remaining steps. |
| `PITBOX_DISABLED_IN_PROJECT` | Run `pitbox settings show --effective` for the intended project and check which layer sets `preferences.integration.enabled` to `false`. Ask the owner to change that layer if the tools should be enabled. |

If the CLI reports `no-workspace`, run from an initialized Pitbox workspace or set `PITBOX_ROOT`. If it reports `failed` for an unsupported or incomplete flag, check the [command reference](commands.md) and retry with the supported flags.

## Related pages

- [Commands](./commands.md) for settings commands.
- [Connect agents](../how-to/connect-agents.md) for the proposal rate limit.
- [Core concepts](../guide/core-concepts.md) for workspace sources and installed copies.
- [Turn Pitbox off for one project](../how-to/turn-pitbox-off-for-one-project.md) for opt-out and verification.
