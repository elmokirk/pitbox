---
title: Publish a Pack
description: Export reviewed Skills with ready-to-run install commands and no generated-file edits.
navigation:
  group: How-To
  order: 60
---

# Publish a Pack

Export a Pack into a separate repository. Recipients install included Skills through the skills installer or Claude Code, without Pitbox. `--repo` supplies the real destination; `--license` supplies your Pack license. Generated files need no hand edits.

## Prepare three Skills

Start with three reviewed, governed Skills:

| Skill | Source | Default export |
|---|---|---|
| `team-release-checks` | Your local folder | Copy the audited bundle |
| `team-review-notes` | Your reusable local workflow | Copy the audited bundle |
| `team-api-helper` | A GitHub repository | Reference the repository and full pinned commit |

Import local folders with `pitbox add <folder> --json`, review each preview, then repeat with `--yes --expect PLAN_REF --json`. Select an external Skill with `pitbox add example/api-tools --skill team-api-helper --json`; `-s` also selects a Skill. `pitbox add example/api-tools/team-api-helper` and a pasted `npx skills add example/api-tools --skill team-api-helper` produce the same plan. Without a selection, `add` copies every Skill in the repository into the Inbox.

A Skill is own when its origin is a local directory (or unset) and its layer is not external. An explicit internal layer also declares ownership, including a GitHub origin. All other sources, including ZIP/.skill archives, other URLs and external layers, are external and need a supported GitHub URL plus a full pinned commit to export. Unsupported sources are blocked even with `--copy-external`. Local source paths and workspace `skill.yaml` metadata never ship. Hashes exclude `skill.yaml`, including nested manifests. New exports record an exact-byte hash for each copied Skill, and Pitbox checks it when adding the Pack. Older exports retain their existing hash format.

Ingest conservatively records an external layer. For local content you own, review ownership, then preview `pitbox provenance set <name> --layer internal --handle <public-handle> --json` and apply with `--yes --expect PLAN_REF --json`. Do not reclassify third-party content to bypass export restrictions.

Every copied or referenced member must pass the publication audit. Review personal context, workflows and required dependencies first. This scope selects names starting with `team-`; check that its preview contains only the intended Skills:

```bash
pitbox provenance set --group team- --publication eligible --json
pitbox provenance set --group team- --publication eligible --yes --expect PUBLICATION_PLAN_REF --json # replace PUBLICATION_PLAN_REF with the value printed above
pitbox pack create team-tools --members team-release-checks,team-review-notes,team-api-helper --description "Release and review tools" --json
pitbox pack create team-tools --members team-release-checks,team-review-notes,team-api-helper --description "Release and review tools" --yes --expect PACK_PLAN_REF --json # replace PACK_PLAN_REF with the value printed above
```

Use each preview's `data.plan_ref` in its matching apply command. Eligibility does not clear privacy flags. Internal provenance also needs a public author handle: set it through `pitbox provenance set <name> --handle <public-handle> --json` and apply the reviewed preview. GitHub ingest records the source URL and pinned commit automatically; missing reference metadata can be supplied with `provenance set <name> --url <url> --ref <commit>`.

## Keep a private backup of the selection

Pack creation saves member selections in `registry/packs.yaml`, which is git-ignored by default. Before moving machines, deliberately copy only that file into a private backup or an owner-controlled private repository. Restore it into the cloned workspace after reviewing any existing definitions, then check `pitbox pack list --json` and each Pack's members. An exported Pack repository does not restore the workspace selection. Never force-add all ignored files; settings, receipts and installation observations stay machine-local. See [New machine setup](new-machine.md#back-up-and-restore-private-pack-definitions) for the full procedure.

## Preview and export

Substitute your intended destination for `example/team-tools`. The output parent must exist; output must be outside the workspace and empty or absent. Linked paths and output paths containing shell expansion characters are refused.

```bash
pitbox pack export team-tools --repo example/team-tools --owner "Example Team" --license ./LICENSE --out ../team-tools --json
pitbox pack export team-tools --repo example/team-tools --owner "Example Team" --license ./LICENSE --out ../team-tools --yes --expect EXPORT_PLAN_REF --json # replace EXPORT_PLAN_REF with the value printed above
```

`--repo` is required when applying and rejects a `.git` suffix; a preview without it warns and prints no placeholder install commands. `--owner` sets the maintainer display name, defaulting to the owner in `--repo`, then `git user.name` when no repository is supplied, never an email. `--license <file>` copies your chosen license to root `LICENSE`; without it, the plan warns that recipients get no reuse rights for your own content. Retain the same options when regenerating or checking.

Output contains included bundles under `skills/`, `.claude-plugin/marketplace.json`, `.gitattributes` with `* text=auto eol=lf` (text normalized, binary files untouched), `skillpack.yaml`, `README.md` and the optional root `LICENSE`. `skillpack.yaml` records `generator: pitbox`, the repository, copy/reference decisions, source commits and content hashes. One inline Claude plugin uses `source: "."`. The README includes consumer commands, source credits and [Made with Pitbox](https://github.com/elmokirk/pitbox).

GitHub Skills stay references by default. To ship their bytes, preview and apply with `--copy-external`; each external bundle needs its own root `LICENSE` or `LICENSE.*`. This includes external Skills nested inside an own bundle: inseparable bundles are blocked until copying is explicit and every nested external member is licensed. Review redistribution rights yourself. A Pack must contain at least one copied Skill, because references alone install nothing through either consumer.

High scanner findings block export. Plans print findings from high to low severity, with rule, qualified path (`skills/<name>/<file>` or `generated/<file>`), line and excerpt before any blockers. After reviewing a Skill finding, `--allow-findings "review reason"` permits it; `skillpack.yaml` records the reason and rule IDs per copied Skill. High findings in generated files cannot be overridden: fix the description, license or other generating input and preview again. This never overrides privacy, missing licenses, incomplete scans or leaks. Every generated file also passes the scanner; README descriptions render as escaped plain text. The output leak scan checks private paths, secrets, emails and configured deny terms. Static checks do not prove semantic privacy or behavioral safety.

## Publish and install

After apply, Pitbox prints these commands with your real destination and a double-quoted absolute directory:

```bash
git -C "/absolute/path/to/team-tools" init
git -C "/absolute/path/to/team-tools" add -A
git -C "/absolute/path/to/team-tools" commit -m "Initial Pack export"
gh repo create example/team-tools --public --source "/absolute/path/to/team-tools" --push
```

Review the generated files and licenses and obtain publication approval before running them. Pitbox itself never creates a remote repository or pushes.

The generated README already contains:

```bash
npx skills add example/team-tools
claude plugin marketplace add example/team-tools
claude plugin install team-tools@team-tools
```

In a Claude Code session:

```text
/plugin marketplace add example/team-tools
/plugin install team-tools@team-tools
```

Both consumers install copied Skills only. References have separate install instructions; the installer's default branch may differ from the recorded commit. Pitbox resolves references at their pinned commits:

```bash
pitbox add example/team-tools --json
pitbox add example/team-tools --yes --expect INGEST_PLAN_REF --json # replace INGEST_PLAN_REF with the value printed above
```

Pack ingest adds copied and referenced Skills to the private Inbox, preserving reference provenance. It checks copied-bundle hashes before copying Skills into Inbox and rejects duplicate members or invalid sources. Ingest changes no agent.

## Detect generated-file drift

From the source workspace:

```bash
pitbox pack export team-tools --repo example/team-tools --owner "Example Team" --license ./LICENSE --out ../team-tools --check --json
```

`--check` writes nothing, rejects `--yes`/`--expect`, and exits 1 for changed or missing generated paths (including `.gitattributes`) and unexpected entries under `skills/`. It normalizes text line endings, so a Windows checkout with `core.autocrlf=true` passes. Other repository files, such as `.github/workflows/ci.yml`, remain outside the comparison. CI needs the reviewed source workspace and original export options; a Pack alone cannot regenerate its sources.

## Verify installers

`tests/pack-install.test.mjs` exports and commits a fixture, then installs into an isolated temporary HOME. The test uses the exact `skills@1.7.4` development dependency installed by `npm ci`, with network connections blocked. A missing or mismatched installer fails the test. Claude validation, marketplace registration and plugin installation run when Claude is available, otherwise report an explicit skip.

Locally, run `npm ci`, then `npx vitest run tests/pack-install.test.mjs`. Never use normal agent configuration for fixture installs. Before release, have a recipient try the published-repository commands too; local fixtures cannot prove public GitHub access.

## Troubleshooting

- **Publication audit:** after privacy review, run `pitbox provenance set <name> --publication eligible --json`, then apply with `--yes --expect PLAN_REF --json`; resolve named provenance and required-dependency blockers first.
- **Privacy flag:** remove personal material from the canonical Skill, review the flag and dependencies, then clear only the flag whose cause is resolved; scanner overrides never clear it.
- **Scan finding:** inspect the file and line, remove unsafe content or preview Skill findings with `--allow-findings "review reason"` after deliberate review; generated-file high findings require corrected inputs.
- **Unsupported external source:** supply its supported GitHub source and full pinned commit, or remove the member; archives, other URLs and external local paths cannot export.
- **Missing output parent:** create the named parent directory, then preview again.
- **Missing external LICENSE:** retain its original root license after checking redistribution rights, or leave the Skill referenced; nested bundles require explicit copying and a license in each external member.
- **Deny terms not set:** create `private/local/export-deny-terms.txt` with one private name or handle per line, or pass `--deny-terms <file>`, then preview again.
- **No copied Skills:** add an own Skill or use `--copy-external` with licensed external members.
- **Check drift:** regenerate into a fresh empty directory with the original options, review differences, then replace only generated files in the Pack checkout.
- **Repository missing:** add `--repo <owner>/<name>` to preview and apply; generated files need no edits.
- **Output not empty or plan changed:** choose a fresh sibling directory, repeat the preview and use its new reference.
- **Invalid source, duplicate or hash mismatch:** correct the canonical Pack/source selection and regenerate; do not edit `skillpack.yaml` by hand.
- **Reserved marketplace name:** choose another name; see the [Claude marketplace reference](https://code.claude.com/docs/en/plugins/marketplace-reference).

Related: [Commands](../reference/commands.md), [Local workflows](../reference/local-workflows.md), [JSON contract](../reference/json-contract.md), [MCP tools](../reference/mcp-tools.md).
