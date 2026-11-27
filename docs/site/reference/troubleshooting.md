---
title: Workspace and upload error codes
description: Resolve outdated workspace layouts, duplicate uploads, and Skill installation conflicts.
navigation:
  group: Reference
  order: 95
---

## Legacy workspace layout (`legacy-layout`)

Pitbox stops validation and registry rebuilds when it encounters the former
layout or lifecycle value. The error names the affected paths or manifests.
The Skills view and action alerts show the repair hint and error code alongside
the message.

1. Move raw drops from `skills/in-progress/inbox/` to `ingest/raw/` first.
2. Move governed Skills from `skills/in-progress/<category>/` to
   `skills/inbox/<category>/`, keeping their relative paths and setting
   `lifecycle: inbox` in each moved `skill.yaml`. Resolve any destination
   collisions manually before moving files. Remove the empty legacy tree.
3. If the error lists manifests in current folders, move Skills awaiting review
   or previously switched off to `skills/inbox/` and set `lifecycle: inbox`.
   For other Skills, set the lifecycle to match the folder. Keep bundle members
   with their bundle root when moving the bundle.
4. Run `pitbox validate`, then rebuild with `pitbox registry build --yes` and check with `pitbox registry check`.

## Duplicate upload (`duplicate-upload`)

The named file is already in the upload area. Open **Uploaded files** to
review that file, or rename the incoming file and upload it again.

## Sync plan changed (`plan-stale`)

If a selected Skill or a member of its bundle was turned Off after review,
Pitbox refuses the affected batch before installing it. A changed or missing
source can also invalidate the plan. Run `pitbox sync-all` again with your
original selection and targets, then review the current plan before confirming.

## Partial batch results

A batch apply receipt lists item outcomes in `data.items`. The status is
`succeeded`, `skipped` or `failed`. Read `error.code`, `error.message` and
`error.hint` on a skipped or failed item before retrying. A nonzero exit can
accompany completed work. For a saved sync run, inspect the same item results
with `pitbox sync-all --status <run-id> --json`. For a saved removal run,
use `pitbox deactivate-selected --status <run-id> --json`.

- `sync-batch-failed` or `deactivation-failed` means an install or removal
  could not be verified. Inspect the affected agent copy, then preview again.
- `clone-failed` or `update-failed` means Pitbox could not read or apply one
  upstream update. Check access to the stored upstream repository and revision,
  then run `pitbox update --all --check --json`. You can apply other reviewed
  updates when their sources are available and pass review. High findings block
  the affected Skill.
- `unexpected-envelope` can mean a saved receipt is corrupt. Preview a new
  batch and compare the current item states before applying it.
- `scan-limit` means an item exceeded the file size, count or depth limit.
  The app lists the affected Skill and how to recover. Other eligible Skills from a mixed intake can still go to the Inbox. If every Skill exceeds a limit, reduce or split the source and review it again before applying changes.
- `invalid-name` can mean that a Skill in the intake has an invalid name. Use up to 128
  lowercase letters and digits, with single hyphens between groups. For a single
  Skill root, you can preview again with `--rename <new-name>`.
- `selection-conflict` or `candidate-collision` identifies an item skipped
  during review. Check the hint for the matching installation or workspace name.
- `not-found` means a source or Pack could not be located. Verify the source
  exists or use `pitbox pack list` to find a Pack.
- `failed` can report an unknown Skill. Run `pitbox search <query>` and use a
  Skill from the results.

For a mixed intake, review the eligible Skills and refused items together. The
app and command line use **Intake source** when a refused Skill's name is unsafe
to display. A preview with eligible Skills includes a `data.plan_ref`, even if
the command exits with code 1. Confirm that reference to add the eligible Skills
to the Inbox. Fix refused items before previewing them again.

```bash
pitbox add "./your-skills" --strict --json
pitbox add "./your-skills" --strict --json --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

## Related installed copies (`nested-copies-present`)

A Skill can remain visible inside an installed parent bundle. A bundle can
also have members installed separately. Global deactivation stops before
writing when it finds either case. Review the target-specific removal commands
shown in the hint. For a legacy copy, review manual removal from the reported
target. Then preview global deactivation again.

## Skill is Off (`off-skill`)

Pack export skips a Skill when it or a related bundle member is Off. An update
in that state changes the workspace source only. To include the Skill in the
export or roll out the update, review `pitbox activate <skill>` for the named Off
Skill, then preview the export or sync again.

## Retired MCP tool (`tool-retired`)

Replace `sync_request` with `lifecycle_request` and pass `"action":"sync"` and the Skill name in `skill`. Update the client tool allowlist if it still names the old tool.

## Invalid MCP arguments (`invalid-arguments`)

The message names the tool and the invalid field, including its index for an array item. Refresh `tools/list`, correct the field using the advertised schema, and retry the call. For example, pass lifecycle target IDs as `"targets":["pi"]`. Invalid calls create no queue files. See [MCP tools](./mcp-tools.md).

## MCP workspace access error (`workspace-io-error`)

Open the named location inside the Pitbox workspace. Check that each parent is a directory and that Pitbox can read it and, for a queue or lock, write to it. For example, if `private/local` is a regular file, ask the owner to move it aside so Pitbox can create the directory. If the missing location is `registry/harness-audit.json`, ask the owner to run `pitbox harness audit --json`. Retry the tool after fixing the location. See [MCP tools](./mcp-tools.md).

## Source URL contains credentials (`url-credentials`)

Remove the username and password from the source URL. Configure a Git
credential helper for private repositories, then preview the intake or update
again using the clean URL. If the message identifies a query or fragment,
remove that part of the URL before retrying.

## Invalid source URL (`url-other`)

Copy a valid HTTPS URL. Remove control characters such as tabs and line breaks
inside the URL, then rerun the preview.

## MCP search omits provenance or returns `search-response-too-large`

Check `origin_kind` when `origin_url` is null. Local paths and unsafe values are hidden. `data.truncated: true` means at least one metadata field exceeded its limit. For a `search-response-too-large` error, retry with a smaller `k` or a more specific query. See [MCP search scope and origin](./mcp-tools.md#search-scope-and-origin).

See [Troubleshooting tasks](../how-to/troubleshoot.md),
[Skill lifecycle](../guide/skill-lifecycle.md) and [Commands](./commands.md).

## Error code lookup

The message in a receipt may describe the specific failure in more detail. Use
the code to find the next step.

| Code | What happened | Next step |
| --- | --- | --- |
| `adopt-failed` | Pitbox could not add an installed Skill to the workspace. | Review the current installation and select it again. |
| `all-collided` | Every incoming Skill has an occupied destination. | Rename the incoming Skills or choose different sources before previewing again. |
| `candidate-collision` | A Skill already uses this candidate name. | Compare the existing and incoming copies before choosing a unique name. |
| `candidate-review-failed` | Pitbox could not prepare a candidate for review. | Check the candidate files with pitbox validate and preview again. |
| `clone-failed` | Pitbox could not retrieve the upstream repository. | Verify that the repository and revision are reachable with your Git credentials. |
| `deactivation-failed` | Pitbox could not finish removing a Skill. | Preview removal again and review the current copy and target. |
| `discovery-failed` | Pitbox could not find or read Skills in a source. | Check that the source is readable and contains a SKILL.md. |
| `discovery-incomplete` | Pitbox checked only part of the installation catalog. | Review the reported sources, then reload the catalog before making a selection. |
| `doctor-mcp` | The local MCP server did not answer the health check. | Run pitbox connect for your agent and retry pitbox doctor. |
| `doctor-node` | Pitbox could not verify the Node.js runtime. | Check node --version against the Pitbox installation requirements. |
| `doctor-registry` | The Skill registry failed its health check. | Run pitbox validate, then preview a registry rebuild. |
| `doctor-target:agents` | The General agents destination failed its health check. | Check access to the General agents Skill folder and retry pitbox doctor. |
| `doctor-target:claude-code` | The Claude Code destination failed its health check. | Check access to the Claude Code Skill folder and retry pitbox doctor. |
| `doctor-target:cursor` | The Cursor destination failed its health check. | Check access to the Cursor Skill folder and retry pitbox doctor. |
| `doctor-target:github-copilot` | The GitHub Copilot destination failed its health check. | Check access to the GitHub Copilot Skill folder and retry pitbox doctor. |
| `doctor-target:opencode` | The OpenCode destination failed its health check. | Check access to the OpenCode Skill folder and retry pitbox doctor. |
| `doctor-target:pi` | The Pi destination failed its health check. | Check access to the Pi Skill folder and retry pitbox doctor. |
| `doctor-workspace` | The workspace failed its health check. | Run pitbox validate from the intended workspace and fix the reported issue. |
| `duplicate-unit-name` | Multiple units in the source have the same Skill name. | Rename the duplicate units or select just one of the copies. |
| `duplicate-upload` | The upload area already contains a file with this name. | Open Uploaded files or rename the incoming file before retrying. |
| `empty` | The requested source or selection is empty. | Choose a source containing a Skill and preview the operation again. |
| `ENOTDIR` | A file occupies a location that requires a directory. | Open the reported location and move the file aside if it belongs elsewhere. |
| `failed` | The requested operation was rejected. | Review the receipt message and run the relevant command without confirmation to review the current state. |
| `inspection-failed` | Pitbox could not inspect the selected source. | Check that its files are readable and retry the inspection. |
| `invalid` | The input failed validation. | Check the reported field against the command help and preview again. |
| `invalid-arguments` | The request has missing or invalid arguments. | Check the command help or refresh MCP tools/list, then correct the named argument. |
| `invalid-frontmatter` | Pitbox could not read the YAML header in SKILL.md. | Fix the reported YAML header and run pitbox validate. |
| `invalid-manifest` | Pitbox could not read or validate the Skill manifest. | Fix the reported skill.yaml fields and run pitbox validate. |
| `invalid-name` | The selected Skill name has an invalid format. | Choose a Skill found by pitbox search and retry. |
| `invalid-reference` | Pitbox could not use the requested revision or item reference. | Check the reference against the current source and preview again. |
| `invalid-settings-input` | The setting key, value or scope is invalid or reserved. | Use the settings reference to correct the input, then preview the command again. |
| `invalid-source` | Pitbox cannot use the selected source. | Choose a supported directory, archive or repository URL and preview again. |
| `invalid-subpath` | The selected path does not identify a supported location inside the source. | Choose a relative path inside the source and preview again. |
| `leak-deny-term` | The export contains a blocked term. | Review the reported file and remove the blocked content before exporting again. |
| `leak-email` | The export contains an email address. | Remove the email address from the reported file before exporting again. |
| `leak-home-path` | The export contains a local home directory path. | Replace the machine-specific path with a portable example before exporting again. |
| `leak-l2-path` | The export references a private instance location. | Remove the private reference from the reported file before exporting again. |
| `leak-secret` | The export contains text that resembles a secret. | Remove the credential from the file and replace it in the issuing system if it is real. |
| `legacy-layout` | The workspace still uses the former Skill layout. | Move files to the current layout described above and run pitbox validate. |
| `library-conflicts` | The library preview found conflicting Skill names. | Review the conflicts and select a smaller set of units or resolve the names. |
| `library-install-failed` | Pitbox could not finish installing the selected library. | Inspect the per-item receipt, then preview installation for the affected Skills. |
| `license-required` | The selected source has no usable license evidence. | Verify the upstream license and record it before previewing again. |
| `linked-target` | The destination resolves to an agent folder with shared storage. | Choose the owning destination shown by pitbox harness audit and preview again. |
| `lock-io` | Pitbox could not access the workspace lock. | Check access to the workspace lock directory and retry. |
| `lock-recovery-busy` | Another process is recovering a workspace lock. | Wait for recovery to finish and retry the operation. |
| `member-collision` | A bundle member collides with another Skill. | Compare the member with the existing Skill before renaming or excluding it. |
| `missing-member` | A referenced Pack or bundle member is missing. | Restore the missing member or remove its reference before previewing again. |
| `nested-copies-present` | Other installed copies still contain this Skill or its members. | Review the target-specific removal steps described above. |
| `nested-external` | An external Skill is nested inside another governed unit. | Review the outer unit and choose an independent source before continuing. |
| `no-copied-skills` | Pitbox found no eligible installed copies to adopt. | Use pitbox harness audit to locate a standalone installed Skill. |
| `node-version` | The current Node.js version is unsupported. | Install a supported Node.js version and rerun pitbox doctor. |
| `no-workspace` | Pitbox could not find a workspace. | Run pitbox init in the intended folder or invoke Pitbox from an existing workspace. |
| `not-found` | Pitbox could not find the requested source or item. | Check the source location or choose an item from pitbox search or pitbox pack list. |
| `nothing-to-adopt` | No selected installed copies can be added. | Review the catalog and select a copy with an eligible source. |
| `npx-ref-unsupported` | The installer cannot use this upstream revision format. | Use a supported repository URL or a verified local source. |
| `off-skill` | A Skill is Off and unavailable for installation or export. | Preview turning the named Skill on, then preview the original operation. |
| `pack-drift` | Pack membership or member content changed since the reviewed snapshot. | Compare the current Pack with the reviewed copy and preview again. |
| `plan-stale` | The reviewed plan changed before it could be applied. | Run the command without --yes to review a fresh plan. |
| `publish-blocked` | The publication audit found a blocking issue. | Review the publication findings and resolve them before exporting again. |
| `python-missing` | Pitbox could not find the Python runtime for the requested operation. | Install Python as described in the setup guide and retry. |
| `registry-collision` | More than one Skill uses the same registry name. | Compare the affected manifests, resolve their names, and preview a rebuild. |
| `registry-incomplete` | Some Skills could not be included in the registry. | Run pitbox validate and fix the load failures before rebuilding. |
| `registry-out-of-date` | The stored registry differs from the current workspace. | Run pitbox registry build after validating the workspace. |
| `repo-map-out-of-date` | The stored repository map differs from the current workspace. | Run pitbox registry build to refresh the generated map. |
| `scan-high` | The exact bytes have High findings without a recorded approval. Activation and installation are blocked for this Skill. | Review the flagged files and resolve the findings. At intake, explicitly accept reviewed findings with `--accept-findings` and apply a fresh plan. |
| `scan-limit` | The source exceeded a scan size, count or depth limit. | Split or reduce the source, then run the preview again. |
| `scan-missing` | The Skill has no scan receipt. | Run a scan or preview again to obtain findings for the current files. |
| `scan-stale` | The scan receipt belongs to older Skill content. | Run the scan again before reviewing the changed files. |
| `search-json-parse-failed` | Pitbox received a search response it could not read. | Retry the search with a narrower query and check the provider if it recurs. |
| `search-response-too-large` | The search response exceeded the size limit. | Retry with a smaller result count or a more specific query. |
| `selection-conflict` | A selected item needs review before Pitbox can proceed. | Review the item hint and resolve the conflict before previewing again. |
| `shared-destination` | Another installation uses the same destination folder. | Review every agent that uses the folder before confirming changes. |
| `skill-lab-missing` | The Skill Lab component is unavailable. | Install Skill Lab with the workspace setup and retry the command. |
| `source-unreadable` | The selected source could not be read. | Check that the source exists and your account can read it. |
| `stale-bundle` | The bundle changed since it was reviewed. | Preview the bundle again and check the current member list. |
| `strict-collision` | Strict mode found an occupied destination. | Rename or exclude the conflicting Skill and preview again. |
| `sync-batch-failed` | An install batch did not complete for every item. | Open Installations, check the affected agent copy, then preview sync again. |
| `sync-failed` | Pitbox could not finish copying a Skill. | Check the source and destination permissions, then preview sync again. |
| `tool-failed` | No registered Skill matches the requested name, or the tool could not complete. | Check the input and workspace state before retrying the named tool. |
| `tool-retired` | The requested tool was retired. | Refresh tools/list and use lifecycle_request for a sync request. |
| `triage-failed` | Pitbox could not record the requested review decision. | Refresh the Inbox and verify that the request is still awaiting review. |
| `unavailable-source` | The source is no longer available at the reviewed location. | Refresh the catalog and choose a currently available copy. |
| `unexpected-envelope` | A saved receipt or tool reply has an invalid format. | Preview a new batch and compare the current item states before applying it. |
| `unrecognized` | Pitbox did not recognize the source format or request. | Check the command help and choose a supported input. |
| `unsafe-bundle` | The bundle contains an unsupported link or unsafe path. | Remove the unsafe entries and scan the bundle again. |
| `unsupported-file` | Pitbox cannot import this file type. | Choose a supported archive or a directory that contains SKILL.md. |
| `update-failed` | Pitbox could not apply the upstream update. | Verify upstream access and run pitbox update --all --check --json. |
| `url-credentials` | The source URL contains credential or query data. | Remove the embedded data and preview intake with a clean URL. |
| `url-other` | The source URL has an unsupported or malformed format. | Use a valid HTTPS URL without control characters and preview again. |
| `validation-failed` | Workspace files failed validation. | Run pitbox validate, correct the reported files and preview again. |
| `workspace-busy` | Another operation holds the workspace lock. | Wait for the current workspace operation to finish and retry. |
| `workspace-io-error` | Pitbox could not read or write a workspace location. | Check that the reported location has the required type and permissions. |
