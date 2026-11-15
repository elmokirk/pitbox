---
title: Settings
description: "Every configurable key in pitbox.settings.json"
navigation:
  group: Reference
  order: 40
---

# Settings

> All configurable keys in `registry/pitbox.settings.json` (gitignored, instance layer).

## Example settings

```jsonc
{
  "schema_version": 1,
  "preferences": {
    "ingest": {
      "prefix_with_library_name": true,
      "auto_bundle_root": true, // reserved; settings set refuses this key
      "internal_drop_folder": true, // reserved; settings set refuses this key
      "library_ask_on_rootless": true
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

### `ingest`

| Key | Default | What |
|---|---|---|
| `prefix_with_library_name` | `true` | Suggest family prefix for library members at install |
| `auto_bundle_root` | `true` | Reserved; not currently read by the CLI. `settings set` refuses it. |
| `internal_drop_folder` | `true` | Reserved; not currently read by the CLI. `settings set` refuses it. |
| `library_ask_on_rootless` | `true` | Ask whether to bundle rootless multi-skill sources |

### `sync`

| Key | Default | What |
|---|---|---|
| `default_scope` | `"user"` | Reserved; current sync uses the pinned installer's user/global scope. `settings set` refuses it. |
| `skills_base_dir` | `""` | Reserved for a later install-layout feature; `settings set` refuses it because it does not affect the current installer destination. |

v0.1 always uses `--copy`. The removed `preferences.sync.link_kind` setting is ignored; doctor warns once per run when it is present. Delete the obsolete key. Native linking follows in v0.2.

### `scan`

| Key | Default | What |
|---|---|---|
| `strict` | `false` | Block high scan findings before ingest/adopt/update and sync; also block missing/changed scan hashes before sync. Proposal approval blocks high findings even without strict mode, unless reviewed with an explicit findings reason. Accepts `true` or `false`. `--strict` enables blocking and `--no-strict` overrides the workspace default for one invocation. |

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

The server also refuses new proposals while 50 unresolved proposal files exist. Owner decisions free pending slots; they do not reset daily limits.

## How to change

```bash
pitbox settings set preferences.propose.rate_limit_per_agent 10 --yes
pitbox settings show
```

Every change is ops-logged (`pitbox ops log`).
`settings set` accepts only keys with current runtime behavior. It rejects unknown or reserved paths and invalid values before writing. Preview the effective value with `--json`, then use `--yes --json` in non-interactive scripts.

## Related pages

- [Commands](./commands.md) for settings commands.
- [Connect agents](../how-to/connect-agents.md) for the proposal rate limit.
- [Core concepts](../guide/core-concepts.md) for link modes.
