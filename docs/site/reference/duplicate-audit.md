---
title: Authors and Duplicate Audit
description: Inspect canonical author provenance and review exact normalized Skill-content duplicates without deleting or publishing anything.
navigation:
  group: Reference
  order: 7
---

# Authors and duplicate audit

In **Skills**, open a Skill to see its canonical `author`, optional `author_handle`, internal/external `layer` and production `origin`. A handle is display metadata, not a verified account or an access grant. The local JSON registry report now includes `author` separately from these optional fields.

```bash
pitbox registry report --json
pitbox duplicate-audit --json
```

Open **Find exact duplicate candidates** in the local Skills view to run the second command on demand. `data.exact[]` lists Skills whose normalized `SKILL.md` content and relative reference files hash alike after removing only identity/version metadata. Each group includes a SHA-256 digest and the canonical authors; this is evidence for a **manual review**, not permission to merge or delete either Skill. Bundle roots are not reported as duplicates of their own members. `data.shared_sources[]` separately lists Skills with the same recorded origin URL/ref; one repository can legitimately contain many different Skills, so this is a source grouping rather than a duplicate finding. `warnings[]` lists items that could not be scanned, such as linked references. An empty exact list with warnings is not a complete pass.

To resolve a real duplicate, compare both full Skill bodies, authors, dependencies and current installations in the local reader and audit. Select a canonical source through the normal reviewed lifecycle; the audit itself has **no mutation flags**. Neither an internal layer nor a shared Pack gives another user access rights. The same Skill may be referenced in several Packs without a second source copy; department-level remote rights are not implemented yet.

Related: [Commands](./commands.md), [Core concepts](../guide/core-concepts.md), and [Troubleshooting](../how-to/troubleshoot.md).
