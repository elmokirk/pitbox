---
title: Skill change history
description: Read when a Skill last changed and which client reported the change.
navigation:
  group: Guide
  order: 50
---

# Skill change history

Open the Skills column picker and enable **Updated** and **Updated by**. Updated
sorts by date; Updated by sorts and filters by actor. For the upstream change
or import date in the Skill reader, see [Source provenance](../reference/source-provenance.md).
Registry JSON and the MCP `skill_detail` tool expose `updated` and
`updated_by`. Older Skills fall back to their added date and show
`unknown (before v0.1)` when the actor was not recorded.

Edits, approved proposals and tag/provenance changes record a timestamp and actor
in the workspace manifest. New imports and adopted Skills start with their added
date. Restoring a snapshot records a new change while leaving the stored snapshot
untouched. Installation and lifecycle actions enter the operations log without changing
the Skill's last content/metadata change.

```bash
pitbox edit your-skill --description "Use this Skill to review examples" --json
# Review the diff and scan.
# replace PLAN_REF with the value printed above
pitbox edit your-skill --description "Use this Skill to review examples" --yes --expect PLAN_REF --json
pitbox ops log 20 --json
```

The default actor is `cli`; the local UI bridge records `pitbox-ui`. An upstream
update records `upstream:<origin>`. Set `PITBOX_ACTOR` for another CLI caller to a
non-reserved kebab-case label of at most 64 characters, for example `my-agent`.
The names `cli`, `pitbox-ui`, `upstream:*` and `mcp:*` are reserved. The UI bridge
sets its internal marker itself; callers do not need to configure it.

Recovering an audited installed edit of the same Skill records
`upstream:harness-copy` in the existing manifest change fields and operations log;
the update ledger keeps the installed source path. Its upstream origin, URL, base
revision and path mapping stay unchanged, including when using **Keep this
installed version** in the [local UI](../how-to/use-the-local-ui.md). The next
[source update](../reference/update-all.md) may show a divergence from that local
edit; review the diff before applying it.

MCP actors use `mcp:<client>` from `initialize.clientInfo.name`. Stateless calls
can provide `_meta["io.modelcontextprotocol/clientInfo"].name` (the short
`_meta.clientInfo.name` form is also accepted); the fallback is `mcp:agent`.
These labels are **reported by the client**, never verified identities or
authorization. The separate `agent` field still controls the existing request
rate limits. A client named `pitbox-ui` is recorded as `mcp:pitbox-ui`.

`metadata-sync` copies the stored updated date (or added date) into SKILL.md's
`metadata.updated_at`; it never substitutes today's date. A legacy manifest with
neither date receives no invented timestamp. The date field changes only when its
day differs. Actor names are never mirrored into SKILL.md. Upgrading can cause a
one-time date correction; later metadata syncs do not mark every Skill changed.

Pack exports keep the existing stronger privacy rule: no workspace `skill.yaml`
is exported. Local actors and manifest timestamps stay private. SKILL.md's date
mirror remains unchanged, preserving member hashes and successful re-import.

## Troubleshooting

If a concurrent change invalidates a plan, the CLI writes nothing for that stale
manifest and says **Skill changed meanwhile; preview again** (earlier checks may
say **Plan changed**). Preview again and review the new result. A labels-map batch
checks all selected manifests before its first write. The UI automatically loads
a fresh preview and explains why; it still requires a new confirmation.

See [Commands](../reference/commands.md), [Review agent requests](../how-to/review-agent-requests.md),
[Capabilities](../capabilities.md), and [Quickstart](../getting-started/quickstart.md).
