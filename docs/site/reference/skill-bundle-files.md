---
title: Skill bundle file reads
description: List and safely preview canonical Skill references, scripts and assets through local CLI and UI contracts.
navigation:
  group: Reference
  order: 11
---

# Skill bundle file reads

Read a canonical Skill bundle without activating it, installing it or executing its files:

```bash
pitbox skill-files your-skill --json
pitbox skill-file your-skill --file references/guide.md --json
```

`skill-files` returns `data.name`, `files[]` with bundle-relative `path`, byte `size` and `kind: file|blocked`, plus `truncated`. `skill-file` returns `data.name`, relative `path`, `size` and `kind: markdown|text|image|unsupported`. Text uses `content`; recognized images use a fixed `mime` and `imageBase64`. Unsupported files include a reason. Successful unsupported results are not a read error.

Both routes are read-only. Names resolve from actual canonical manifests, not a caller-supplied root. Enumeration stops at 512 returned files, depth eight or 2,048 visited entries and reports partial coverage. Other text previews are capped at 256 KiB and images at 1 MiB. Symlinks, junctions, hard links, unsafe relative paths, executable bytes and invalid UTF-8 are blocked. Image checks validate magic signatures, not complete decoding.

The local UI uses `GET /api/skill-files?name=...` and `GET /api/skill-file?name=...&file=...`, fixed CLI argument arrays and a 15-second backend timeout. Clicking a name in Skills opens a modal with the tree and preview. Closing returns to the inventory. The direct `/skills/<name>` route reuses the same content. Default SKILL.md reuses the existing bounded detail response; other files use the new read contract. HTML/SVG/code render as escaped source, Markdown uses the safe renderer and remote media is not fetched automatically.

## Troubleshooting

- **Canonical bundle unavailable / ambiguous name:** inspect canonical manifests and links; do not supply an arbitrary directory to bypass resolution.
- **File unavailable:** select an actual bundle-relative file. Absolute paths, `..`, linked files and read-time replacements are rejected.
- **Partial listing:** use the CLI to inspect intended larger content separately; the modal does not claim complete enumeration.
- **Unsupported / too large:** read the reason and inspect the file locally. No script execution or decoder installation follows automatically.
- **Timeout:** the read is bounded; retry after checking the local CLI. A failed file read does not change the inventory or selection.

Related: [Feature mapping](../../product/FEATURE-MAPPING.md), [Commands](commands.md), [JSON contract](json-contract.md).
