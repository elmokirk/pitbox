---
title: Source provenance
description: Inspect the author, source location, revision and fingerprints recorded for a Skill.
navigation:
  group: Reference
  order: 37
---

After you preview and confirm `pitbox add`, `pitbox ingest-from`, `pitbox adopt` or a new Skill proposal, find the Skill in Inbox. Open its `skill.yaml` and look under `provenance_meta`. A later source update refreshes the capture and preserves `ingested_at`.

In the local UI, open **Skills** to see the declared author and verified source
owner in separate columns. Use **Columns** to restore hidden provenance columns
or show **Version** in the table. Select a Skill to see the same information in its reader, including
Bundle membership and any recorded prefix. Recorded prefixes are display-only.
Configurable prefixes for new imports are deferred to v0.1.1. The source date shows the verified change date when available, or **imported**
followed by the import date. If neither date is recorded, the field is blank.
Hover over or focus the information button beside **Source** in the reader to
see the recorded upstream folder. Hover over a truncated Skill name or focus
its link with Tab to see the full name. The reader shows **Source not recorded** when the Source cannot be identified.

| Field | What it tells you |
| --- | --- |
| `source_id` | The Source the Skill came from, as an opaque key. Pitbox computes it from the intake, never from a `skill.yaml` in the source. See [Source key](#source-key). |
| `declared_author` | The exact text declared in the source metadata. The manifest's main `author` field remains normalized. |
| `source_owner` | The owner in the GitHub source address used for the checkout or recorded by matching installer evidence. |
| `upstream_name`, `upstream_path`, `prefix` | The original name and source-relative folder, plus any recorded prefix from an earlier import. A source root uses `.`. |
| `origin_ref`, `changed_at` | The pinned revision and the date of the last commit affecting the Skill folder at that revision, when available. |
| `source_digest` | A SHA-256 identifier for the relative file paths and raw file contents before Pitbox normalizes them. |
| `reviewed.scan_fingerprint` | The imported Skill’s scan fingerprint before this field was written. |

When a source value is unknown, the new fields use `null`. Older manifests may omit them. For an adopted copy with installer evidence, the bytes must match before Pitbox records a source digest or uses a pinned revision from the installer. This check covers the bundle root and all its members. An installer branch name alone cannot identify a revision.

Pitbox trims surrounding whitespace and removes HTTP(S) query strings and
fragments before previewing or recording a source URL. URLs with embedded
credentials, internal control characters, or remaining query or fragment
delimiters are rejected. Local paths containing URL delimiters are recorded as
encoded file URLs. See [credential errors](./troubleshooting.md#source-url-contains-credentials-url-credentials)
and [invalid source URLs](./troubleshooting.md#invalid-source-url-url-other).

## Adopted installer entries

When you adopt a copy that another installer manages and its bytes match the hash that installer recorded, the Skill's provenance gets `adopted_installer`: a fingerprint of the verified installer entry and the agent folders that adoption covered. It records no local path. `sync` then refreshes the copy locally and keeps the other installer's lock entry; see [Installer updates](../how-to/installer-updates.md).

## Source key

Every intake writes `provenance_meta.source_id`. Skills from one Source share one key, so you can find everything that one import brought in. To look up a key, run `pitbox registry report --json` when the workspace is idle and read the row in `registry/install-status.json`, or use MCP `skill_detail`. Both return the key with a display `source_label`. Neither field ever contains a local path.

| Source | `source_id` | `source_label` |
| --- | --- | --- |
| GitHub repository or skills.sh entry | `github:<owner>/<repo>` in lower case, the same for every branch, commit and selected Skill | `owner/repo` |
| Local folder | `folder:<16 hex>`, a hash of the folder's real path. `./tools` and its absolute path give the same key | folder name when recorded, otherwise `Local folder` |
| ZIP or `.skill` file | `archive:<16 hex>`, the start of the archive's SHA-256. Two different archives with the same file name get different keys | file name when recorded, otherwise `Archive` |
| Adopted from an agent folder | `installed:<target id>`, for example `installed:claude-code` | `Installed in Claude Code` |
| Agent proposal | `agent:<agent label>` | `Proposed by <agent label>` |
| Imported Pack repository | the Pack repository's own `github:` key | `owner/repo` |
| Manifest written before this field | derived when read: `github:<owner>/<repo>` from a GitHub `origin_url`, otherwise `legacy:<16 hex>`, one key per Skill root | `Source not recorded` (the UI adds the Skill folder name) |

Pitbox never rewrites an existing manifest to add the key, because accepted findings are bound to the exact bytes of `skill.yaml`. Updates and restores preserve the recorded key. `pitbox adopt --path` uses `installed:<target id>` for a folder inside an agent folder and `folder:<16 hex>` for any other folder. An adopted archive uses its own `archive:<16 hex>` key.

A Source without a root `SKILL.md` always imports as separate Skills with the same key. A Source with a root `SKILL.md` and nested Skills imports as one Bundle. Example:

```bash
pitbox add ./tool-collection --json
pitbox registry report --json   # rows in registry/install-status.json carry source_id and source_label
```

See also [Commands](./commands.md), [Adoption selection](./adoption-selection.md), [Update all](./update-all.md) and [Security scan](../guide/security-scan.md).
