---
title: Workspace and upload error codes
description: Resolve outdated workspace layouts, duplicate uploads, and Skill installation conflicts.
navigation:
  group: Reference
  order: 95
---

## Brief output and operation details

If a brief result shows `ok: false`, follow its `hint`. Run `pitbox ops show <op>` in the same workspace to inspect the full error and any actions that finished. If it returns `op-not-found`, check the workspace and recent IDs with `pitbox ops log --json`. A failure that occurred without a writable workspace can still return an ID, but there is no saved record. Repeat the preview with `--verbose` to inspect its details before retrying an apply.

For `plan-stale` after a remote `add`, preview the same source, Skill and target again. The fetched copy is cached briefly. If it expires, Pitbox fetches again and checks the refreshed bytes against your original reference before applying.

See the [JSON contract](json-contract.md#output-detail), [commands](commands.md) and [scan guide](../guide/security-scan.md).

## Source contains no Agent Skill

If `pitbox add` reports that it found no `SKILL.md`, preview the folder that
contains the Skills, such as `pitbox add "./your-repo/skills"`. For a GitHub
repository, pass the GitHub folder URL. A GitHub Action or plugin needs a
`SKILL.md` before Pitbox can treat it as an Agent Skill.

## Skill from a plugin repo does not work after import

Agent plugins (for example Claude Code or Codex plugins) bundle Skills with hooks, commands and MCP servers. Pitbox imports only the Skill folders and copies them as individual Skills. A Skill that runs scripts through a plugin-root variable such as `${CLAUDE_PLUGIN_ROOT}`, or that relies on the plugin's hooks, does not work as a copied Skill. Install such plugins with your agent's own plugin command instead. Pitbox does not read or change Skills that agents load from installed plugins.

## Invalid intake frontmatter (`invalid-frontmatter`)

Open the `SKILL.md` named in the error. The path starts at the source root.
Fix the YAML header and give `description` a non-empty string value. Then
preview the same source again, for example `pitbox add "./your-skills" --json`.
Pitbox leaves the entire batch unstaged until the malformed file is fixed.

## Labels map encoding (`labels-map-encoding`)

Save the JSON file as UTF-8 and preview the tag changes again. UTF-8 accepts
an optional byte order mark. UTF-16 LE and BE require one. A decoded NUL
character or invalid byte sequence causes this error. In Windows PowerShell 5.1,
use `Set-Content -Encoding UTF8` to save a supported file, then pass the path
with `--labels-map-file`. See [Edit tags](../how-to/edit-tags.md).

## Legacy workspace layout (`legacy-layout`)

Pitbox stops validation and registry rebuilds when it encounters the former
layout or lifecycle value. The error names the affected paths or manifests.
Workspace views show the repair hint and error code alongside the message.
Choose **Retry** after completing the steps below.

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

For `adopt --activate`, request a fresh preview if the source, registry or
active destination changed. If High findings block the preview, review and
resolve them in the source before retrying direct activation.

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

## Source install skipped a Skill (`scan-high`)

`pitbox add <source> --install <targets>` installs every clean Skill of a Source
and skips Skills with High findings. The preview marks them
`will_skip: "scan-high"`, the apply exits 1 and lists them as `skipped`, and
brief output names `done` and `skipped`, and its `next` carries both recovery
commands in order. The skipped Skills stay in the Inbox.
Show the findings to the owner and hand over the printed command. To accept, the owner
runs `pitbox activate <name> --accept-findings` in a terminal, applies that plan, then
`pitbox sync <name> --target <targets>`. Do not repeat `pitbox add`; the imported
names would collide. For a fresh Source, preview
`pitbox add <source> --install <targets> --accept-findings` instead and apply
that plan once. If brief output says `Nothing to apply`, every Skill is blocked:
hand the owner the command. Adding `--accept-findings` needs an interactive confirmation in a terminal; without one the command fails with `owner-confirmation-required`. See
[Install a whole Source](../how-to/install-a-whole-source.md).

## Source scope is empty or changed (`not-found`, `plan-stale`)

`pitbox activate --source <id>` returns `not-found` when no Inbox root belongs
to that Source, and `sync-all --source <id>` when no Active Skill does. Read
the `source_id` as described in [Source provenance](source-provenance.md#source-key) or use `owner/repo` for GitHub
Sources. If a Skill joins or leaves the Source after the preview, the apply
returns `plan-stale`; preview again and apply the new plan.

## Related installed copies (`nested-copies-present`)

A Skill can remain visible inside an installed parent bundle. A bundle can
also have members installed separately. Global deactivation stops before
writing when it finds either case. Review the target-specific removal commands
shown in the hint. For a legacy copy, review manual removal from the reported
target. Then preview global deactivation again.

## Removing a Skill is refused (`unmanaged-copy`, `unsafe-path`, `bundle-member`, `required-by`)

`pitbox remove` deletes only registered folders under `skills/` and only
agent copies whose bytes match the workspace. A copy you edited in an agent
folder, a link or junction inside the Skill folder, or a bundle member named
alone stops the plan before anything changes. Compare the copy with
`pitbox diff <name> --target <id>`, remove the link, or remove the bundle
root. See [Remove a Skill](../how-to/remove-a-skill.md).

A Skill that another Skill requires (a `dependencies` entry without
`optional: true` in its `skill.yaml`) is refused with `required-by`: removing
it would leave the workspace invalid, and Pitbox would then refuse further
writes until you repaired it. The message names the Skills that require it.
Preview the command the hint prints, which removes them together (with
`--brief` it is `next`), remove those Skills first, or edit their
`skill.yaml` so they no longer require it.

If `pitbox remove` stops partway, for example because a file is locked, the
Skills it already removed stay removed and the failed Skill keeps its folder.
Close the program that holds the file, then run `pitbox remove <remaining names>`
to preview again and apply that plan.

## Project install is refused

`pitbox project install`, `status` and `remove` stop before writing anything. See [Project Skills](../how-to/project-skills.md).

- `targets-required`: No `--target`, and the project has no `.claude/skills`, `.agents/skills`, `.claude`, `.agents`, `CLAUDE.md` or `AGENTS.md`. Fix: Add `--target claude-code` or `--target agents`
- `unsupported-target`: The target is not `claude-code`, `agents`, `codex`, `opencode`, `pi`, `cursor` or `grok-build` (for example `hermes`). Fix: Use `claude-code` or `agents`
- `project-dir-invalid`: Choose an existing local project outside the home folder itself, the workspace and package, configured agent folders, and the home's `AppData` and `Library` folders. Use `pitbox sync` for global installs. If a project copy already exists in a reserved location, save it and manage it by hand.
- `unsafe-path`: A link, junction or special file in the Skill or in `.claude/skills` / `.agents/skills`. Fix: Replace it with ordinary files after review, then preview again
- `skip-differs` (exit 1): The project copy differs from the workspace Skill. Fix: Install: preview the diff with `--replace`. Remove: review, then `--force`. Both keep a backup under `registry/_backups`
- `plan-stale`: The Skill or the project copy changed after the preview. Fix: Preview again and apply the new `plan_ref`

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

## Workspace history warnings

These are warnings of a write; the change is applied in every case. See [Workspace history](../guide/workspace-history.md) and the [JSON contract](./json-contract.md#restore-steps-history-and-confirmation-records).

- `history-not-committed`: the command wrote, moved, replaced or deleted a file that had uncommitted changes before it (yours, or an earlier Pitbox write that was not committed), so Pitbox made no commit and left your Git index as it was. Run the printed commands, which commit only the files named, or commit yourself. To keep a file out of the history, move it out of the workspace instead. The next Pitbox write commits again.
- Skill changes in the Git index, index flags or missing Git identity can prevent Pitbox from suggesting `git add` and `git commit`. Inspect the named paths and follow the explanation in the warning. A later write checks the conditions again.
- `history-left-out` with the registry can name another Skill folder whose uncommitted files hold up the registry. Inspect them with the printed status command. A later write records the registry after you deal with those files. If you added your own version of a generated file to the Git index, the write has already replaced the copy on disk. Use the printed diff to inspect your version in the index. Redirect the printed show command into a file to keep it.
- `commit-index-stale`: the commit was made, but the Git index update failed. Inspect the paths with the printed status command. The next Pitbox write repairs the entries that still match their state before the commit and keeps entries you added to the index afterwards (`history-index-repaired`).
- `commit-failed` "the commit would fail pitbox validate": the Skills this commit changes are not consistent. Run `pitbox validate`. If it passes, the inconsistency is in files on disk that are not committed (`git status` lists them) or in the last commit: run `pitbox doctor` and read `last-commit`.
- `skill-env-file`: a `.env` file in a Skill folder is installed into agent and project folders and recorded in the history like every other Skill file. Keep secrets out of Skill folders and ship an example file such as `.env.example`.

## Write warnings (`workspace-not-default`, `workspace-upgraded`)

These are entries in the `warnings` array of a write, not errors; the command still ran.

- `workspace-not-default`: the current folder selected a different workspace from the recorded default. Run from the intended workspace or set `PITBOX_ROOT` explicitly. Text output prints the chosen workspace first. See [workspaces](../guide/workspaces.md).
- `workspace-upgraded`: this write converted the registry to 0.1.1. Upgrade any CLI, plugin or MCP entry still using 0.1.0; see [Upgrade Pitbox](../how-to/upgrade.md). It appears once, on the write that converts.

## Error code lookup

The message in a receipt may describe the specific failure in more detail. Use
the code to find the next step.

| Code | What happened | Next step |
| --- | --- | --- |
| `adopt-failed` | Pitbox could not add an installed Skill to the workspace. | Review the current installation and select it again. |
| `all-collided` | Every incoming Skill has an occupied destination. | Rename the incoming Skills or choose different sources before previewing again. |
| `bundle-member` | The Skill is a member of a bundle and cannot be removed alone. | Remove the whole bundle with the pitbox remove command named in the hint. |
| `candidate-collision` | A Skill already uses this name. | Compare the existing and incoming copies before choosing a unique name. |
| `candidate-review-failed` | Pitbox could not prepare an imported Skill for review. | Check the Skill files with pitbox validate and preview again. |
| `clone-failed` | Pitbox could not retrieve the upstream repository. | Verify that the repository and revision are reachable with your Git credentials. |
| `copy-unverified` | A copy Pitbox made does not match its source, or a link in the source could not be recreated as a link (Pitbox copies links as links and never follows them), so Pitbox stopped before using the copy; the source is unchanged. | Check free disk space and programs that change files during a copy (antivirus, sync tools), then run the command again. For a link on Windows: enable Developer Mode, or replace the link with the folder or file it points to. |
| `deactivation-failed` | Pitbox could not finish removing a Skill. | Preview removal again and review the current copy and target. |
| `delete-unverified` | A path Pitbox deleted is still there, so it was not reported as deleted. | Close programs that hold files in it (editor, antivirus, file indexer), then run the command again. |
| `discovery-failed` | Pitbox could not find or read Skills in a source. | Check that the source is readable and contains a SKILL.md. |
| `discovery-incomplete` | Pitbox checked only part of the installation catalog. | Review the reported sources, then reload the catalog before making a selection. |
| `doctor-mcp` | The local MCP server did not answer the health check. | Run pitbox connect for your agent and retry pitbox doctor. |
| `doctor-node` | Pitbox could not verify the Node.js runtime. | Check node --version against the Pitbox installation requirements. |
| `doctor-registry` | The Skill registry failed its health check. | Run pitbox validate, then preview a registry rebuild. |
| `doctor-target:agents` | The General agents destination failed its health check. | Check access to the General agents Skill folder and retry pitbox doctor. |
| `doctor-target:claude-code` | The Claude Code destination failed its health check. | Check access to the Claude Code Skill folder and retry pitbox doctor. |
| `doctor-target:cursor` | The Grok Build destination failed its health check. | Check access to the Grok Build Skill folder and retry pitbox doctor. |
| `doctor-target:opencode` | The OpenCode destination failed its health check. | Check access to the OpenCode Skill folder and retry pitbox doctor. |
| `doctor-target:pi` | The Pi destination failed its health check. | Check access to the Pi Skill folder and retry pitbox doctor. |
| `doctor-workspace` | The workspace failed its health check. | Run pitbox validate from the intended workspace and fix the reported issue. |
| `duplicate-unit-name` | Multiple units in the source have the same Skill name. | Rename the duplicate units or select just one of the copies. |
| `duplicate-upload` | The upload area already contains a file with this name. | Open Uploaded files or rename the incoming file before retrying. |
| `empty` | The requested source or selection is empty. | Choose a source containing a Skill and preview the operation again. |
| `ENOTDIR` | A file occupies a location that requires a directory. | Open the reported location and move the file aside if it belongs elsewhere. |
| `failed` | The requested operation was rejected. | Review the receipt message and run the relevant command without confirmation to review the current state. |
| `harness-audit-incompatible` | The saved installation check uses an older list of agents. | Retry in Installations or run `pitbox harness audit --json` before calling drift_report again. |
| `host-unavailable` | The publish host CLI is missing or not signed in; Pitbox never reads its credentials. | Run gh auth login (install the GitHub CLI first if it is missing), then preview the publish again. |
| `host-unsupported` | The publish host is not supported in this version. | Use --host github or omit --host. |
| `inspection-failed` | Pitbox could not inspect the selected source. | Check that its files are readable and retry the inspection. |
| `invalid` | The input failed validation. | Check the reported field against the command help and preview again. |
| `invalid-arguments` | The request has missing or invalid arguments. | Check the command help or refresh MCP tools/list, then correct the named argument. |
| `invalid-frontmatter` | Pitbox could not read the YAML header in SKILL.md. | Fix the reported YAML header and run pitbox validate. |
| `invalid-manifest` | Pitbox could not read or validate the Skill manifest. | Fix the reported skill.yaml fields and run pitbox validate. |
| `invalid-name` | The selected Skill name has an invalid format. | Choose a Skill found by pitbox search and retry. |
| `invalid-reference` | Pitbox could not use the requested revision or item reference. | Check the reference against the current source and preview again. |
| `invalid-repo` | The repository name is not a plain owner/name pair. | Use a repository name such as your-name/team-tools, then preview again. |
| `invalid-settings-input` | The setting key, value or scope is invalid or reserved. | Use the settings reference to correct the input, then preview the command again. |
| `invalid-source` | Pitbox cannot use the selected source. | Choose a supported directory, archive or repository URL and preview again. |
| `invalid-subpath` | The selected path does not identify a supported location inside the source. | Choose a relative path inside the source and preview again. |
| `leak-deny-term` | The export contains a blocked term. | Review the reported file and remove the blocked content before exporting again. |
| `leak-email` | The export contains an email address. | Remove the email address from the reported file before exporting again. |
| `leak-home-path` | The export contains a local home directory path. | Replace the machine-specific path with a portable example before exporting again. |
| `leak-l2-path` | The export references a private instance location. | Remove the private reference from the reported file before exporting again. |
| `leak-secret` | The export contains text that resembles a secret. | Remove the credential from the file and replace it in the issuing system if it is real. |
| `legacy-layout` | The workspace still uses the former Skill layout. | Move files to the current layout described above and run pitbox validate. |
| `license-required` | The selected source has no usable license evidence. | Verify the upstream license and record it before previewing again. |
| `linked-target` | The destination resolves to an agent folder with shared storage. | Choose the owning destination shown by pitbox harness audit and preview again. |
| `lock-io` | Pitbox could not access the workspace lock. | Check access to the workspace lock directory and retry. |
| `lock-recovery-busy` | Another process is recovering a workspace lock. | Wait for recovery to finish and retry the operation. |
| `member-collision` | A bundle member collides with another Skill. | Compare the member with the existing Skill before renaming or excluding it. |
| `missing-member` | A referenced Pack or bundle member is missing. | Restore the missing member or remove its reference before previewing again. |
| `nested-copies-present` | Other installed copies still contain this Skill or its members. | Review the target-specific removal steps described above. |
| `nested-external` | An external Skill is nested inside another governed unit. | Review the outer unit and choose an independent source before continuing. |
| `no-copied-skills` | Pitbox found no eligible installed copies to adopt. | Use pitbox harness audit to locate an installed Skill root. |
| `node-version` | The current Node.js version is unsupported. | Install a supported Node.js version and rerun pitbox doctor. |
| `no-workspace` | Pitbox could not find a workspace. | Run `pitbox init <workspace path>` once; on an existing workspace it only makes it the default for every folder. |
| `not-found` | Pitbox could not find the requested source or item. | Check the source location or choose an item from pitbox search or pitbox pack list. |
| `nothing-to-adopt` | No selected installed copies can be added. | Review the catalog and select a copy with an eligible source. |
| `npx-ref-unsupported` | The installer cannot use this upstream revision format. | Use a supported repository URL or a verified local source. |
| `operation-not-running` | The requested batch is no longer the running operation. | Open [Operations](../guide/operation-center.md) to check the latest progress or result. |
| `off-skill` | A Skill is Off and unavailable for installation or export. | Preview turning the named Skill on, then preview the original operation. |
| `op-not-found` | The current workspace has no saved details for the operation ID. | Check the workspace and recent IDs with `pitbox ops log --json`. |
| `pack-drift` | Pack membership or member content changed since the reviewed snapshot. | Compare the current Pack with the reviewed copy and preview again. |
| `plan-stale` | The reviewed plan changed before it could be applied. | Run the command without --yes to review a fresh plan. |
| `publish-blocked` | The publication audit found a blocking issue. | Review the publication findings and resolve them before exporting again. |
| `publish-failed` | Git or the host CLI could not create, commit or push the Pack repository. | Check the reported Git or gh message and gh auth status, then preview the publish again. |
| `project-dir-invalid` | The project folder is missing, the home folder, the workspace, the package folder, or a global install folder. | Run inside a project or pass `--project-dir`; use `pitbox sync` for global installs. |
| `python-missing` | Pitbox could not find the Python runtime for the requested operation. | Install Python as described in the setup guide and retry. |
| `registry-collision` | More than one Skill uses the same registry name. | Compare the affected manifests, resolve their names, and preview a rebuild. |
| `registry-incomplete` | Some Skills could not be included in the registry. | Run pitbox validate and fix the load failures before rebuilding. |
| `registry-out-of-date` | The stored registry differs from the current workspace. | Run pitbox registry build after validating the workspace. |
| `repo-map-out-of-date` | The stored repository map differs from the current workspace. | Run pitbox registry build to refresh the generated map. |
| `request-not-found` | The MCP request ID has no matching entry in the local queue. | Check the ID returned by lifecycle_request or propose_skill. |
| `required-by` | `remove` refused a Skill that another Skill outside this removal requires; removing it would leave the workspace invalid. | Remove the Skills that require it in the same command (the hint prints it) or first, or edit their `skill.yaml` so they no longer require it, then preview again. |
| `scan-high` | The exact bytes have High findings without a recorded approval. Activation and installation are blocked for this Skill. | Review the flagged files and resolve the findings. At intake or with `pitbox activate your-skill --accept-findings`, explicitly accept reviewed findings and apply a fresh plan. |
| `scan-limit` | The source exceeded a scan size, count or depth limit. | Split or reduce the source, then run the preview again. |
| `scan-missing` | The Skill has no scan receipt. | Run a scan or preview again to obtain findings for the current files. |
| `scan-stale` | The scan receipt belongs to older Skill content. | Run the scan again before reviewing the changed files. |
| `skill-not-found` | MCP could not find a registered Skill with that name. | Use registry_search to find the exact name. |
| `search-json-parse-failed` | Pitbox received a search response it could not read. | Retry the search with a narrower query and check the provider if it recurs. |
| `search-response-too-large` | The search response exceeded the size limit. | Retry with a smaller result count or a more specific query. |
| `selection-conflict` | A selected item needs review before Pitbox can proceed. | Review the item hint and resolve the conflict before previewing again. |
| `shared-destination` | Another installation uses the same destination folder. | Review every agent that uses the folder before confirming changes. |
| `skill-lab-missing` | The Skill Lab component is unavailable. | Install Skill Lab with the workspace setup and retry the command. |
| `source-unreadable` | The selected source could not be read. | Check that the source exists and your account can read it. |
| `stale-bundle` | The bundle changed since it was reviewed. | Preview the bundle again and check the current member list. |
| `strict-collision` | Strict mode found an occupied destination. | Rename or exclude the conflicting Skill and preview again. |
| `skip-differs` | A project copy differs from the workspace Skill; the command exits 1. | Install: review the diff with `--replace`. Remove: review, then `--force`. A backup is kept. |
| `sync-batch-failed` | An install batch did not complete for every item. | Open Installations, check the affected agent copy, then preview sync again. |
| `sync-failed` | Pitbox could not finish copying a Skill. | Check the source and destination permissions, then preview sync again. |
| `targets-required` | `pitbox project install` has no `--target` and found no project agent folder, `CLAUDE.md` or `AGENTS.md`. | Add `--target claude-code` or `--target agents`. |
| `tool-failed` | No registered Skill matches the requested name, or the tool could not complete. | Check the input and workspace state before retrying the named tool. |
| `tool-retired` | The requested tool was retired. | Refresh tools/list and use lifecycle_request for a sync request. |
| `triage-failed` | Pitbox could not record the requested review decision. | Refresh the Inbox and verify that the request is still awaiting review. |
| `unavailable-source` | The source is no longer available at the reviewed location. | Refresh the catalog and choose a currently available copy. |
| `unknown-target` | Pitbox received an unsupported agent or target ID. | Choose Claude Code, Codex, Grok Build, OpenCode or Pi and use the ID listed under [Install targets](../how-to/install-targets.md). |
| `unmanaged-copy` | An agent folder holds a copy that does not match the workspace, so Pitbox treats it as not its own. | Compare it with pitbox diff, move it out of the agent folder after review, then preview the removal again. |
| `unexpected-envelope` | A saved receipt or tool reply has an invalid format. | Preview a new batch and compare the current item states before applying it. |
| `unsupported-target` | `pitbox project` accepts only `claude-code`, `agents` and the aliases `codex`, `opencode`, `pi`, `cursor`, `grok-build`. | Use `claude-code` or `agents`. |
| `unrecognized` | Pitbox did not recognize the source format or request. | Check the command help and choose a supported input. |
| `unsafe-bundle` | The bundle contains an unsupported link or unsafe path. | Remove the unsafe entries and scan the bundle again. |
| `unsafe-path` | The Skill folder is outside skills/, contains a link, junction or unsupported file, or a project Skill folder holds one. | Remove the link after review, then preview again. |
| `unsupported-file` | Pitbox cannot import this file type. | Choose a supported archive or a directory that contains SKILL.md. |
| `update-failed` | Pitbox could not apply the upstream update. | Verify upstream access and run pitbox update --all --check --json. |
| `url-credentials` | The source URL contains credential or query data. | Remove the embedded data and preview intake with a clean URL. |
| `url-other` | The source URL has an unsupported or malformed format. | Use a valid HTTPS URL without control characters and preview again. |
| `validation-failed` | Workspace files failed validation. | Run pitbox validate, correct the reported files and preview again. |
| `visibility-mismatch` | The repository was published with another visibility; Pitbox never changes visibility of an existing repository. | Open the repository settings on the host to change its visibility yourself, then preview again with the matching option. |
| `workspace-busy` | Another operation holds the workspace write lock. When a checkpoint exists, the message shows the operation, progress, initiator, elapsed time, and estimated time remaining. | Check [operation status](operations.md). Wait for the operation to finish and retry the write. |
| `workspace-busy` (HTTP 503 in the local UI) | A write started before Pitbox could apply your changes. The notification points to **Operations**. | Open **Operations** in the top bar and follow the current write. You can keep reading and searching. When write buttons become available again, review your changes and retry. |
| `skill-swapping` | The requested Skill is being replaced. | Retry the Skill read shortly. If the writer crashed, the Skill comes back on the next write. Run `pitbox validate` to check the workspace, or run a write to restore the Skill. |
| `workspace-swapping` | A Skill changed while reading the workspace. | Retry shortly to load a coherent result. |
| `workspace-io-error` | Pitbox could not read or write a workspace location. | Check that the reported location has the required type and permissions. |
| `backup-failed` | Pitbox could not save or verify the backup, so nothing was deleted or replaced. | Check free disk space and access to `registry/_backups`, then preview the command again. |
| `backup-invalid` | The named backup has no integrity record, its record is damaged, or its bytes changed after it was saved; nothing was written. | Choose another backup that Pitbox printed for the same path, or inspect the backup folder yourself. |
| `delete-blocked` | A program holds a file in the folder, so nothing was deleted (or the folder was put back as it was). | Close the agent, editor, antivirus or indexer that uses the folder, then run the command again. |
| `restore-conflict` | The original path holds other content, its parent folder is gone, or the workspace already holds a Skill of that name; nothing was written. | Run the printed `pitbox restore` command with `--replace` (the current content is saved first), recreate the parent folder, or remove the other Skill. |
| `restore-unverified` | The restored copy did not match the backup record, so nothing was written to the original path; the backup stays. | Check free disk space and programs that change files during a copy (antivirus, sync tools), then run the command again. |
| `owner-confirmation-required` | A run tried to accept High scan findings (`--accept-findings`, `--allow-findings`) without a terminal prompt or a UI confirmation; nothing was written. | Run the command from the hint yourself in a terminal and type yes at the prompt. To return to the 0.1.0 behaviour, set `preferences.approval.high_findings` to `agent` in a terminal (see the [trust model](../guide/trust-model.md)). |
| `plan-not-displayed` | Local UI only: the confirmed plan is not one this UI window displayed; nothing changed. | Review the action again in the window, then confirm the plan you see. |
| `ui-confirmation-unavailable` | Local UI only: this window cannot confirm High findings, because only the window that `pitbox ui` opened holds the session key; nothing changed. | Run `pitbox ui` (without `--no-open`) and confirm in the window it opens, or run the same command in a terminal and confirm the prompt. |
| `one-step-refused` | `add <source> --install <target> --yes` without `--expect` did not apply in one step (more than one Skill, a name conflict, a High or Medium finding, or `--require-plan`); nothing was written and the preview names the reason. | Review the preview, then apply it with `--yes --expect` and the `plan_ref` the preview printed. |
| `foreign-installer-entry` | Pitbox could not verify the original installer's lock entry for this Skill and target. It left the copy and entry in place. | Review the installation with its original installer. Pitbox has verified examples from skills 1.7.4 and 1.11.0 and accepts matching Git tree hashes. Preview sync again after resolving the mismatch. |
| `file-not-served` | MCP `skill_detail`: the path is not an installable file of a reviewed Skill (a management file such as `skill.yaml`, a nested Skill or a missing file). | Choose a path from the `files` list of `skill_detail` with `full: true`. |
| `file-unavailable` | MCP `skill_detail`: the file could not be read inside the Skill folder (gone, a link, or outside the folder). | Choose a path from the `files` list of `skill_detail` with `full: true`. |
| `file-too-large` | MCP `skill_detail`: the file is over the reader limit (256 KiB of text or 1 MiB for an image). | Ask the owner to open the file in Pitbox. |
| `file-unsupported` | MCP `skill_detail`: the file is neither text nor a recognized image, so it is not served. | Ask the owner to open the file in Pitbox. |
| `skill-too-large` | MCP `skill_detail` with `full: true`: the Skill has more than 512 files or a depth over 8. | Use `skill_detail` with `file` to read single files. |
| `divergent-copies` | Two agent copies hold different edits; the update stops until you keep one. | Compare each copy with the `pitbox diff` commands in the hint, then run one printed keep command. |
| `edited-copy` | Batch item: an agent copy holds an edit that the refresh would replace, so `update --all` left the Skill out. | Run the printed keep command (`--from` with the agent's target id) to keep the edit, or `pitbox update <name>` to replace it after a backup. |
| `local-changes` | Batch item: the workspace has local changes and its upstream is unchanged; there is nothing to update. | Review the local changes when you want to commit them; no update is needed. |
| `no-update-source` | The Skill has no recorded upstream and the command named no `--from`. | Use `--from` with a target id, a zip, a folder or a GitHub URL, or run the printed keep command. |
| `replaces-local-changes` | Batch item: the upstream changed and the workspace has local changes, so `update --all` left the Skill out. | Preview it alone with `pitbox update <name>`; the preview says that it replaces the local changes. |
