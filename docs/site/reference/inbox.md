---
title: Inbox
description: List Inbox Skills by Source and see which agent requests are pending.
navigation:
  group: Reference
  order: 38
---

# Inbox

Run `pitbox inbox` in your workspace after adding Skills to the Inbox or when an agent requests a change.
Each Source shows its Inbox Skills and the number of High and Medium findings. Each entry gives you a command for the next step.

```bash
pitbox inbox
pitbox inbox --brief
pitbox inbox --json
```

The Inbox runs the local scan in memory. It shows rule IDs and severity and leaves workspace files and request decisions untouched.
Findings in a nested Skill count under that Skill. If the scanner hits a limit, that row says so and the counts omit its findings.
Damaged Inbox Skills appear as invalid. Use `pitbox validate` for workspace diagnostics.
The owner uses the printed `pitbox scan` command to review findings and their excerpts. In `--json` output the same
command ends in `--json`, which lists findings by rule, file and line without excerpts.
Use `pitbox activate` to preview activation.
To discard an Inbox Skill, preview removal with `pitbox remove your-skill`.

Pending requests have their own section. The printed `pitbox requests show` command opens the exact draft by its full
request ID so the owner can [review and decide on the request](../how-to/review-agent-requests.md).

The terminal shows the first entries from each visible Source and the totals. Use `pitbox inbox --json` for the full listing.

## Output

`--brief` returns the number of Inbox Skills, Sources, pending requests and High and Medium findings.
It includes `invalid` or `scan_limited` when those states occur. When there are findings, `next` gives the owner a scan command.
`--json` returns `data.sources[]` with `source` (the Source ID), `label`, `skills[]`, `high` and `medium`,
and `data.requests[]` with each pending request's full `id`. Every Skill and request row includes `next`.

- [Skill lifecycle](../guide/skill-lifecycle.md)
- [Security scan](../guide/security-scan.md)
- [Source provenance](source-provenance.md)
- [CLI JSON contract](json-contract.md)
