---
title: Read scan findings
description: Review grouped findings and expand hidden severity levels without changing scan gates.
navigation:
  group: How-To
  order: 35
---

## Reading scan findings

Scan, adopt, ingest-from (and add), update, sync, sync-all, `harness sync`,
library install and pack export show high findings by default. Use
`--severity medium` for medium and high, or `--severity low` for every finding.
`--sort severity|name|path` controls stable ordering (default severity, then name).
The summary counts every level and explicitly identifies hidden findings.

```sh
pitbox scan --all --severity medium --sort name
pitbox scan your-skill --severity low --json
```

JSON retains its existing structure and adds `suppressed: {medium, low}` and
`severity_filter` at the envelope level; finding arrays contain only visible
levels. Scan summaries still count all levels. Display filters never change
strict blocking, content hash receipts or reviewed plan references. Receipts
store content hashes, not finding excerpts. Plain output is used outside a
terminal and when `NO_COLOR` is set. `--json` names each finding by rule,
severity, file and line, never by excerpt, so an agent never reads Skill text
as instructions; read the escaped excerpts in text mode.

Troubleshooting: an unknown severity or sort exits with an error. Choose one of
the values above. A hidden medium finding still affects the content hash; rescan
after changing its file. Activation and installation still block unaccepted High findings.

See [Commands](../reference/commands.md), [JSON contract](../reference/json-contract.md)
and [Troubleshooting](./troubleshoot.md).
