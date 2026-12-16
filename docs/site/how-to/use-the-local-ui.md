---
title: Use the Local UI
description: Open your Pitbox workspace in a local browser and review the same plans as the CLI.
navigation:
  group: How-To
  order: 0
---

# Use the local UI

> **Experimental (alpha).** The local UI is ready to use, and feedback is welcome. Refinements follow in v0.1.x. The CLI and the MCP server are the stable core of Pitbox v0.1.

Use the browser app to review imports, installations and agent requests. On Installations, the Health card runs read-only checks; choose Re-check to repeat them.

Run the optional browser UI from an initialized workspace. The installed package includes the built app; users do not need Nuxt or a separate frontend installation.

```bash
pitbox init ./your-workspace --json
# Review the workspace creation plan, then confirm:
pitbox init ./your-workspace --yes --json
cd your-workspace
pitbox ui
```

Pitbox prints a local URL, binds only to `127.0.0.1`, chooses a free port and opens your browser. Stop the server with Ctrl+C in the original terminal. `PITBOX_ROOT` can select an existing workspace; otherwise Pitbox looks up from the current folder for `registry/skills.yaml` containing `product: pitbox`. An installed package directory (without a `.git` entry) and its subfolders are refused as workspaces, including symlink or junction aliases. Source checkouts with a `.git` file or directory remain valid workspaces. Create a separate workspace for an installed package.

```bash
pitbox ui --port 3690 --no-open
```

Use `--no-open` on a machine without a desktop, or when you want to open the printed URL yourself. Such a window cannot accept High scan findings; only the window that `pitbox ui` opens can ([trust model](../guide/trust-model.md)). Access remains local to that machine. There are no remote-access, account or login options.

- [Refresh after terminal changes](#refresh-after-terminal-changes)
- [Find Skills and review plans](#browse-and-act)
- [Check source updates](#update-skills-from-their-sources)
- [Connect another agent](#connect-another-agent)
- [Import a source or archive](#import-links-and-commands)
- [Compare and resolve copies](#installations-and-resolve)
- [Review new Skills in the Inbox](#review-new-skills-in-the-inbox)
- [Review agent requests](#review-agent-requests)
- [Manage installations](#manage-skills-in-agents)
- [Edit a Skill](#edit-a-skill)
- [Troubleshooting](#troubleshooting)

Search keeps working during a write. Results can change as the operation progresses.

## Refresh after terminal changes

After changing files in a terminal, choose **Refresh** on Skills. Reloading the browser tab may still show cached results. If another Pitbox command is running, wait for it to finish and refresh again.

Skills shows one loading state on entry and during **Refresh** while it loads the registry, installation audit and Pack memberships. Refresh leaves Skills and installed copies intact. **Skills refreshed** stays visible until dismissed. The snapshot age is shown beside **Refresh**. If the check finds changed copies or cannot finish, read the on-screen message before trying again.

See [Troubleshooting](./troubleshoot.md), [Sync Skills](./sync-skills.md) and [Commands](../reference/commands.md).

## Browse and act

![Skills view of an example workspace: one Skill in Inbox, two Active, installation icons per agent](../assets/local-ui-registry.png)

### Find and select Skills

On **Skills**, search and read a Skill's Markdown, text and image files. The table shows **Version** by default. **Declared author**, **Verified owner**, **Bundle**, **Prefix**, and **Source date** show recorded [source provenance](../reference/source-provenance.md). Use **Columns** to change what this browser displays. Filter or sort by **Version**, **Status**, **Declared author**, **Bundle** or **Installations**. Filters in different columns combine. Multiple checked values within one column match any of those values. If no Skills match, choose **Clear filters** to restore the inventory and return focus to **Search skills**.

Group by Source, Bundle or Status to organize the list. The header checkbox selects every Skill matching the current filters across pages and groups. Clearing it preserves selections outside the filter. The selection bar shows the total selected count; **Actions** opens the reviewed actions for that selection.

Status labels include Active, Inbox, Off and Retired. Inbox means waiting for review. Choose **Activate this Skill** to review activation separately; it does not install the Skill. To turn a Skill off, open **Turn off in all agents**, review the destinations, then choose **Turn off 1 Skill**. Use **Cancel** or Esc to leave before confirming. The source stays in the workspace, and the Skill shows Off after verified removal. Retired is a manual state and does not prove installed copies were removed. To delete a Skill from the workspace instead, choose **Remove from workspace** (row menu, Skill detail or the selection bar's **Actions** menu); the review lists the managed copies in global agent folders, the folder and every Pack that loses a member; project copies stay (use `pitbox project remove`). See [Remove a Skill](remove-a-skill.md).

### Compare installations

On **Installations**, inspect agent copies and changed files. **Not in workspace**, then **Bring installed Skills…**, opens [installed-source selection](../reference/adoption-selection.md#select-sources-in-the-app). The import page shows the full catalog, independent of page filters, and starts with nothing selected. Choose **Select all ready**, inspect exclusions and differing copies, then review and confirm. The batch limit is 500 whole units, possibly lower on Windows.

General agents is the shared folder read by Codex, Grok Build, OpenCode and Pi. Missing copies of Skills that are Active and enabled offer Install. Skills in Inbox offer Review activation first. For changed content, compare both copies in [Resolve](#installations-and-resolve) before choosing which to keep.

### Review imports and requests

Open **Installations → Not in workspace → Bring installed Skills…**. Choose **Select all ready**, then **Review selected Skills**. Use **Review findings** to inspect High findings by Skill. Leave out any Skill you want to defer, or explicitly accept its findings for the reviewed version.

Confirm once to start the import operation. Use the status filter and **Show more Skills** to check each outcome, then choose **View Inbox** to review and activate the Skills that were added. Installed files stay untouched. If a copy changed during review, reload the catalog and review it again.

In **Inbox**, add a supported source or archive, or inspect agent requests. Repeat imports name Skills already in the workspace. Requests name their requester, reason and proposed files. File proposal approval applies reviewed files to the workspace. Lifecycle, sync and remove approval shows the plan of the requested change and applies it in one step. An install-source request (a Source or published Pack) is different: **Review installation** runs the reviewed add-and-install plan, and High findings need your explicit checkbox first.

A lifecycle or sync request whose approval did not complete (approved by 0.1.0, which applied nothing, or stopped partway) stays under **Approved, waiting for you** with a button that reviews the rest. Completed approvals and denials appear under **Done today** on their decision date.

### Read a change plan

Each write review names affected Skills and destinations. Read the current scan findings above activation plans and inspect file changes before confirming. Removed lines appear red and added lines green. Expand Details for raw plan entries or Installation details for the command and requested mode.

After confirming, look for the action name in the result title, such as **Installation results** or **Update results**. For a batch, read the outcome summary and check the affected items for recovery steps before retrying. See [partial batch results](../reference/troubleshooting.md#partial-batch-results).

The plan reference identifies the preview you reviewed. If the server refuses a changed plan, refresh and preview again. Proposal approvals block high scan findings. Activation follows the CLI scan policy. The app offers no Skill Lab, local-agent chat or owner settings.

### Manage Packs

A Pack is your own named collection of Skills from any Sources. Saving it installs nothing; publishing to GitHub is a separate, reviewed step (see below and [Publish a Pack](publish-a-pack.md)). Names use lowercase letters, numbers and hyphens, at most 128 characters, with no spaces. Invalid names cannot open a review.

**Similar Skills in this Pack** compares description words and links matching pairs. It does not run your agents. Its global top-50 limit can miss other pairs.

Use **Turn off in all agents** to remove reviewed copies while keeping workspace files. After reactivation, **Restore previous agents** offers a separate installation review based on the latest successful deactivation. Missing history shows no suggestion. Nothing installs until you confirm a fresh plan.

## Update Skills from their sources

On **Skills**, choose **Check for updates**, then **Check sources**. The spinner appears immediately and stays visible until Pitbox shows the result or an error. The check needs network access and fetches the GitHub sources of Active and Inbox Skills without changing workspace Skills or installed copies. It never starts automatically. Local-folder and ZIP imports have no supported upstream origin for this batch.

Review each Skill's current version, added/changed/removed file counts, scan findings and installed copies to back up and reinstall. **Update N Skills** applies the whole batch with the checked plan reference and the same rules as the [CLI batch update](../reference/update-all.md). The receipt stays visible while the registry and installation audit refresh. Update counts and **Update available** chips last only for this app session; a new check replaces them.

### Troubleshooting source checks

Clone errors appear beside successful source checks. High findings keep the batch in review in the app. To apply eligible updates from a mixed review, use the checked CLI plan in [Update all](../reference/update-all.md). Review the finding and use `--allow-findings "<reason>"` in the CLI if appropriate. A changed source or workspace requires a fresh check and approval. Checks and updates have a five-minute server deadline; on a slow network or many repositories use the CLI and refresh the inventory before retrying a timed-out update. See [Security scan](../guide/security-scan.md), [Installation backups](install-targets.md#backups-before-overwriting-copies) and [Troubleshooting](troubleshoot.md).

## Connect another agent

Open **Connect your agent**, then expand **Other agents and remote hosts** for the [Hermes guide](connect-hermes.md), [Docker/container and VPS connections](connect-remote-agents.md), and a generic stdio example for any MCP client. The example uses the installed server path and your workspace's `PITBOX_ROOT`; paths stay inside the collapsed section. Adjust the surrounding keys for your client. Remote agents reach the stdio-only server over SSH; Pitbox opens no MCP port. See [Connect your agents](connect-agents.md) for the standard clients.

## Import links and commands

After a hand edit in strict scan mode, run `pitbox scan <name>` in a terminal, then refresh the app; the app's read-only scan cannot record scan receipts by design (see [Security scan](../guide/security-scan.md)).

In Inbox, paste a GitHub or skills.sh link, `example/repository`, or a supported install command into Source link or skills.sh command:

```text
npx skills add https://github.com/example/repository --skill your-skill
npx -y skills add example/repository --skill your-skill
pnpm dlx skills add example/repository --skill your-skill
bunx skills add example/repository --skill your-skill
```

Pitbox parses these as data and shows the resolved source and optional Skill below the field. It never runs the pasted command. Choose Review import, inspect the downloaded source and scan, then confirm the plan. For local ZIP or .skill archives use Or upload a file instead. A missing uploaded file asks you to upload it again.

Expand **Advanced** for the optional **Skill to import** and **Target name** fields, stacked below the source link. Their information buttons explain each choice. Advanced starts closed and opens when a field has a value or validation error. Use these fields to select one original unit and give it a full workspace name. Names use lowercase letters and digits separated by single hyphens, at most 128 characters. The review dialog can change these choices and request a new preview, including for uploaded archives. Workspace conflict links name and open existing Skills; a root rename cannot fix member collisions. On Skills, **Filters → Source** filters loaded rows by recorded repository, ZIP archive or local copy, and **Columns → Source** makes that Source visible. See [Choose an import name and find its source](import-with-a-target-name.md) for examples and limits.

Drop one `.zip` or `.skill` archive into **Or upload a file**, or choose it from disk, then choose **Upload and review**. The browser rejects unsupported extensions and files over 10 MiB before upload. Advanced choices also apply to this upload's review. The server enforces its own [upload and archive limits](../reference/local-workflows.md#upload-and-archive-limits); uploading stores bytes, while the subsequent import review checks archive contents in a disposable folder.

The upload drop area shows the selected file's name and human-readable size before upload. Long names truncate; hover or focus the name for its full-name tooltip. Remove the selection with the file's remove button to choose another archive. No local folder path is shown.

## Action feedback and Packs

Failed actions keep their inline error and also show an error toast at the bottom right with the server message. For a batch, the summary shows success when every item completes. Mixed results show which Skills need attention and what you can do next. The review footer shows the current phase and elapsed seconds. Import previews have one honest phase, Downloading, unpacking and scanning the source, because the CLI does not send live progress events. During a write Close remains visible and disabled. Update results stay visible while the Skills list refreshes.

New Pack and Edit Pack keep Pack name and Description on separate full-width rows. An untouched name has no error state. After saving, **Install this Pack in agents** opens Choose agents with the Pack members selected. Under **Share as repository** (also in the Pack's row menu), enter `owner/name`, keep **Private** (the default) or choose **Public**, then choose **Publish to GitHub** or **Export**. Both open the same reviewed plan as `pitbox pack publish` and `pitbox pack export`; it lists each member as copied or referenced, and the result shows the repository URL. **Public** adds a warning because anyone can read the Skills. Publishing needs the GitHub CLI signed in (`gh auth login`); see [Publish a Pack](publish-a-pack.md). **Copy agent prompt** gives your agent the repository questions to ask you instead. Delete Pack opens a red confirmation with its member count; only the Pack is deleted. Skills and installations stay untouched. Confirm deletion then opens the normal reviewed plan, whose final confirmation is also red.

Agent requests can be reviewed with unanswered optional questions. Blank answers are omitted when calling the CLI.

## Installations and Resolve

Installations shows one row per Skill and one status per available target folder: green In sync, yellow Missing / partly installed, blue Not in workspace and red Changed outside Pitbox / conflict. A copy whose content differs at the same version reads **Diverged from workspace**, the same word as the CLI. A muted dash means not installed for a Skill in Inbox or Retired. General agents is the shared folder read by Codex, Grok Build, OpenCode and Pi; its header explains those readers.

Search by name, select a target, then use the coloured status menu with counts. Counts follow the search and selected target; each Skill counts once under its worst state. Click Skill or target column headings to sort. Only the column headings stick inside the scrollable table. Skill names open their details. Manage in agents links to the Skill's agent management entry. Resolve and Bring into workspace open the copy review.

Resolve lists the workspace and every audited installed location. Pick the installed copy to compare, inspect changed file and line counts, and select files for a side-by-side diff with line numbers. The newer label uses file modification times, not version ancestry. Only changed hunks and nearby context are shown. Binary and oversized files have no content preview. Partial file lists or hunks carry visible notices; review omitted content separately before deciding. Text differing only by LF/CRLF line endings counts as unchanged and shows a muted note.

Keep workspace version previews `sync --replace-divergent`: review the target and backup folder, then confirm the plan. The CLI backs up the installed directory before replacing it. Decide later returns without writing. For a Skill not in the workspace, pick a copy and choose Bring this copy into the workspace; review its adoption plan and scan. Multiple unmanaged copies can be compared against one another before adoption. Installed files stay untouched during adoption.

For a governed Skill, choose **Keep this installed version** to preview `update <name> --from <audited-copy> --no-sync`. Review changed files, the SKILL.md diff, scan findings and any workspace-newer warning. Confirmation requires the matching plan reference. Material changes bump the workspace version and record a fresh scan while keeping lifecycle unchanged. Installed copies stay untouched and are now older; the receipt links to **Manage in agents** for a separate installation plan. Identical content keeps its version. Unknown paths, aliases instead of realpaths and another Skill's copy are refused. Copies outside supported target folders cannot be replaced with the workspace version from the UI.

Keeping this edit preserves the Skill's upstream source tracking, including its URL, base revision and path mapping. The [change history](../guide/change-history.md) records `upstream:harness-copy`. GitHub Skills stay included in source update checks. The next `pitbox update <name>` reports local changes; when the upstream changes too, `update --all` leaves the Skill out and `pitbox update <name>` says that it replaces your local changes before you confirm. See [Update All](../reference/update-all.md#keep-an-installed-copy).

## Review new Skills in the Inbox

The Inbox has two tabs, **Sources** (Add a source, Uploaded files) and **Agent requests**. New Skills are reviewed in one place: choose **Review N Skills** at the top of the Inbox. The older bookmark `/?lifecycle=inbox&review=1` opens the same review.

1. Skills are grouped by Source, collapsed. Every Skill waiting in the Inbox starts selected. A group header shows the Source, its Inbox count, **N of M active** when some Skills of that Source are already active, and a **Bundle** badge when it contains a Bundle.
2. Clear a Source's checkbox to skip it, or expand the Source to change single Skills. The Source checkbox shows a dash when only some of its Skills are selected. Deselections stay after a refresh.
3. Large Sources page inside the group (50 Skills per page) and have their own search. The counts read **selected / matching / total**. While a search is active, the Source checkbox selects only the matching Skills, and the notice under the search says so.
4. A Bundle is one row; its nested Skills are listed read-only below it and activate with it.
5. Choose **Activate N Skills** in the selection bar. The review lists each Skill. High findings open **Review the risks**, where you accept or skip them before anything changes.
6. The receipt offers **Install in agents** for exactly the Skills that were activated. Choose the agents (the **All N Skills** row selects a whole column), then **Review changes** and **Confirm**. More than 100 Skills are reviewed in plans of up to 100 and applied one after another with one combined result; a plan that changed since your review stops with `plan-stale` instead of running.

Skills without a recorded Source get one group each, **Source not recorded · folder name**; the review never shows local paths. A red **High finding** badge marks rows with High scan findings, and the group header counts them with the same words ("1 High finding", "3 High findings"); on a large Inbox the counts appear a moment after the list, and if the check does not finish the review says **Refresh to retry**. The review has its own default columns (Name, Description, Findings, Version, Status); the Columns menu offers the rest. Its only header action is **Add a source**. The CLI equivalent is `pitbox activate <name...>` followed by `pitbox sync-all --skills a,b --target <agent>`.

## Review agent requests

In Inbox, choose Agent requests, then Review. Read who requested the change, why, and any questions. A file proposal shows the shared file diff, followed by scan findings ordered by severity. The scan also remains visible when high findings block approval. High findings require revision or the separately reviewed CLI override; the UI never bypasses the scan gate.

Choose Apply these files, inspect the plan with its exact destination and lifecycle, then confirm. A new Skill goes to Inbox. An existing Skill is updated in place and keeps its lifecycle, as stated in the CLI plan. After success a toast confirms the change. If installed copies exist, a notice links to Installations to review their older contents. Approval of lifecycle and sync requests applies the requested change in the same step.

### Troubleshooting copy and request reviews

- Unknown target or unaudited path: refresh Installations and select a currently audited copy. Browser requests cannot compare arbitrary filesystem paths.
- Comparison unavailable: a copy may have moved or become a link; refresh and inspect the current locations.
- Partial diff or unavailable scan: inspect the omitted files or resolve the scan error before confirming a write.
- Changed proposal or target: obtain a fresh plan. A previous plan reference cannot authorize changed files.

## Manage Skills in agents

Select Skills, then choose **Actions > Manage in agents**. A Skill row menu, its detail Install button and a Pack row open the same **Choose agents** table. Pack members appear beneath a Pack heading; its checkbox toggles all eligible members in that column. General agents names its four readers in the header tooltip: Codex, Grok Build, OpenCode and Pi.

Rows are Skills and columns are available install folders, with their exact paths. Checked means installed now. Change individual checkboxes; the live summary shows `+N installs, -M removals` per folder. For a Skill in Inbox or Retired, an existing checked cell can be unticked to remove its verified copy without changing lifecycle. Eligible empty cells for Skills in Inbox can be checked: the combined review activates them before installing. Empty cells for retired Skills are disabled because they are not available for activation. Undeclared targets and changed, broken or invalid copies are disabled; resolve copy problems in Installations. Linked folders are disabled and name the canonical target to manage instead.

**Review changes** previews only changed cells. One dialog shows Activations (with scan findings), Removals and Installations, their exact CLI plans, shared-folder effects and double-visibility warnings. **Confirm** applies activations first, then removals, then installations, each with its own reviewed plan reference. If an operation fails, subsequent operations do not run. Results and errors remain in the dialog and also appear as a toast. Refresh and create a fresh review after partial failure. Removing a target installation keeps the Skill's lifecycle unchanged.

For command-line equivalents, see [Choose install folders](install-targets.md).

## First run

If your workspace is empty or contains only the example `pitbox` Skill, and an audit finds installed Skills outside the workspace, the Skills page offers **Bring installed Skills** and **Later**. Later receives initial focus and remembers dismissal in this browser. Installations continues to list those Skills.

Bring installed Skills opens the same **Bring installed Skills** import page as the inventory action. Nothing starts selected. Choose whole units, compare differing copies and exclude conflicts, then review the strict scan and confirm one batch. Installed files stay untouched. See [Select installed sources](../reference/adoption-selection.md#select-sources-in-the-app). Review and activate Skills from Inbox before choosing install folders.

See [Create a workspace](../getting-started/create-a-workspace.md) for terminal onboarding and batch limits.

## Edit a Skill

Open a Skill. **What it does** shows its frontmatter Name and Description; the pencil beside Description edits only that trigger field. Available agents, Pack links and the recorded Source follow. **Files**, **Security scan**, and **Source and provenance** start collapsed. The scan header keeps severity counts visible: low uses blue, medium amber, high red.

Expand **Files**, select a text file and choose **Edit file**. Write Markdown or plain text in the monospace editor; **Preview** uses the existing safe Markdown renderer. Regular UTF-8 text files up to 256 KiB are editable. Linked, binary and oversized files remain read-only.

Choose **Review save** to enter the embedded review in the same dialog. **Back** returns to the draft without discarding it. Inspect the unified diff, security findings and patch version, then **Confirm changes**. Saving preserves lifecycle, rescans the bundle and records the operation. A stale plan requires a fresh review. High findings block saving; see [Edit reference](../reference/edit.md) for the explicit CLI override.

After saving, **Update it in the agents where it is installed?** lists only detected installed targets. **Yes, review agent updates** prepares a separate sync plan for those exact targets. Closing the result leaves installed copies unchanged.

Leaving a dirty editor, closing its Skill dialog or navigating to another page asks **Discard your unsaved changes?**. Closing the browser tab uses the browser's native unsaved-change warning.

See [Edit reference](../reference/edit.md), [Security scan](../guide/security-scan.md) and [JSON contract](../reference/json-contract.md) for limits and failure handling.

A deactivated bundle can be reactivated in its existing `skills/active/` folder after reviewing a fresh activation plan. Reactivation sets the root to `enabled: true`. Nested members keep their previous settings. Installation remains a separate reviewed action. Deactivation previews mark empty destinations as `already-absent`, in both the CLI and the UI.

Empty Inbox tabs explain how to add a source or connect an agent. An empty installation filter offers Clear filters.

Connect your agent starts with what the connection enables and a Copy command button. Expand Terminal setup and confirmation for installation prerequisites and the separate apply command.

The Skills refresh, Refresh audit and Refresh inbox announce Updated just now after all reads succeed. Failed refreshes keep their error and retry guidance.

On phones, the installation search takes a full row and filters wrap below it. Inbox tabs wrap their labels, and the source URL field uses its own row. The Inbox review hides the Description and Status columns on a phone; the High finding badge sits under the Skill name.

## Troubleshooting

- **A local path was pasted as a source:** use Or upload a file for ZIP or .skill archives. The link field accepts supported links, repository shorthand and the commands shown above.
- If you see `Staged file unavailable`, upload the archive again, then review its import.
- **Upload or archive limit:** choose one ZIP or .skill file below 10 MiB. The server's 10 MiB request cap includes multipart overhead, so a file just below that size can still need reducing. Split archives over 2,000 entries or 50 MiB of extracted file content. Unsafe paths and symlink entries must be removed from the source archive before a new review.
- **Upload filename already exists (409).** Uploads never overwrite an archive with the same filename in `ingest/raw`. Open **Uploaded files** and choose **Review import** for the existing archive. If you need to upload different contents, rename the local ZIP or .skill file and select it again. Refreshing the Inbox or reloading the page does not remove an existing upload. Uploading stores the archive in `ingest/raw`. Review the import and activation separately.
- **Request questions:** blank answers are optional; enter an answer if needed, then request a fresh review.

- **No workspace found:** run `pitbox init <path>`, enter that directory, or set `PITBOX_ROOT` to an existing workspace.
- **Package directory cannot be a workspace:** create or select a workspace outside the installed package. Changing the path through an alias does not bypass this check.
- **Port unavailable:** omit `--port` for a free port, or choose another number from 1 to 65535. Non-loopback `--host` values are refused.
- **Browser did not open:** open the printed URL manually. The server can still be running.
- **403 response:** use the printed HTTP URL directly. Embedding the app in another site, cross-site API calls and writes without a matching Origin are refused.
- **Built UI missing in a source checkout:** use Node 22.20+ for the build, run `npm ci --prefix ui`, then `npm run build --prefix ui`. Installed release packages already include the output.
- **Nothing installed yet:** open Skills and choose **Manage in agents** to review your first installation. Checking an Inbox Skill activates it before installing in the same review. For an Off Skill, first review `pitbox activate your-skill`.
- **Agent changes stopped:** inspect the receipts; remaining operations did not run. Refresh the audit and review again.
- **Changed outside Pitbox:** follow the cell link to Installations and resolve the copy before changing its checkbox.
- **Plan changed:** refresh the affected view and request a fresh preview before confirming.

## Maintainers: browser protections

All API routes reject browser requests marked cross-site or same-site before starting a CLI process. Host and peer checks limit access to loopback. Writes also require an exact matching HTTP Origin, an accepted content type and a bounded Content-Length. All responses, including `/_nuxt/` static assets, prevent framing and MIME sniffing and omit referrers. These protections complement the local listener; this app is not a hosted service.

## Related

- [Quickstart](../getting-started/quickstart.md)
- [Sync Skills](sync-skills.md)
- [Install a whole Source](install-a-whole-source.md)
- [Remove a Skill](remove-a-skill.md)
- [Publish a Pack](publish-a-pack.md)
- [Connect agents](connect-agents.md)
- [JSON contract and plan references](../reference/json-contract.md)

The Skills summary reads **N skills · installed in M agents**. Open the agent count to see names with logos. The guide keeps the same content height across tabs and scrolls its content beside the section list.


Scan findings show High by default, grouped by Skill and file. Severity badges include text and icons. Choose Medium and above or All to include more findings; the selection is remembered for this browser session. A counted Show control reveals the hidden remainder. Long excerpts are limited to three lines; hover for the complete message. The Skills banner counts Skills with differing copies once and links to Installations. A failed installation check instead asks you to refresh.

**Bring installed Skills…** opens the searchable import table. Resolve differing copies where needed. Installed files stay untouched. Choose **Review selected Skills** to see the confirmation. Open **Review findings**, filter by Skill or severity, and use the remaining count to show more findings. Select **Leave out** to remove a whole Skill from the selection. **Accept High findings** adds the reviewed Skills to the Inbox and records acceptance for those bytes. Activation is a separate action. The result offers **View Inbox** and **Import more**. If a copy changes during review, choose **Reload catalog** and review it again. See [Import review](../reference/adoption-selection.md#review-findings-before-adding-to-inbox).
