---
title: Use the Local UI
description: Open your Pitbox workspace in a local browser and review the same plans as the CLI.
navigation:
  group: How-To
  order: 8
---

# Use the local UI

The Installations page shows the same read-only doctor checks in its Health card; choose Re-check to run them again.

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

Use `--no-open` on a machine without a desktop, or when you want to open the printed URL yourself. Access remains local to that machine. There are no remote-access, account or login options.

## Refresh after terminal changes

After a CLI command or an external file edit, choose **Refresh** on Skills. The UI reuses stored projections rather than watching every source file live. **Older snapshot** is an age warning after five minutes, not an immediate detector of each terminal change; a young snapshot can already need refreshing.

Refresh regenerates the registry and installation audit in sequence because both use the workspace lock. Repeated refresh clicks do not start overlapping work. **Updated just now** appears only after both projections and the displayed reads succeed. If another command holds the lock, the error remains visible: wait for it to finish and choose Refresh again. No source or installation is changed by refreshing. See [Troubleshooting](./troubleshoot.md), [Sync Skills](./sync-skills.md) and [Commands](../reference/commands.md).

## Browse and act

![Registry of a freshly initialized example workspace](../assets/local-ui-registry.png)

Captured headlessly from an `init` workspace with an isolated home directory. The only Skill shown is the shipped Pitbox example.

- **Skills:** search the registry and read a Skill's bounded Markdown, text and image files. Raw HTML and Markdown image requests stay inert. Select Skills to manage their install folders; activate staged or previously deactivated Skills from their details. Activation changes lifecycle only; review a separate Install plan to place the Skill in a tool. Each Skill page shows the Skill's current scan findings, with any high findings danger-marked, before you review activation.
- **Installations:** inspect harness copies and drift, then review an adoption plan if needed. When a Skill has several installed copies, choose the tool and path you want to adopt. Pitbox checks the selection against a fresh audit before preview and confirmation. A copy edited outside Pitbox (content drift) gets an explanation with both keep-options and the CLI next step instead of a sync offer, because a sync there can only skip the copy. The explanation lists the installed and workspace paths. A copy that is only behind by version keeps the reviewed sync. Missing active Skills offer Install with that Skill selected; staged Skills offer Review activation first.
- **Inbox:** stage a supported source or file, inspect agent requests, and preview the decision before applying it. Imported uploads show Imported with links to their staged or active Skills, including after a reload. A repeat import explains which Skills are already in your workspace. Agent requests name the requester in the list and reviews. After approval or denial the receipt explains the next step; Decided today keeps the latest 20 decisions for this tab session, including after reload. Only short decision summaries are saved in session storage, never draft files. File proposal approval applies the reviewed files to the workspace. Lifecycle and sync approval records the decision only; run the approved action separately.
- **Packs:** maintain private membership lists. Publishing a Pack repository is outside this UI.

Writes show one plain sentence for each CLI plan entry, with affected destinations and shared paths. Pack reviews list their member Skills. Nested installation checks name both the Skill and its target agent. Receipt badges use the same status labels as the Skills list. Raw plan entries stay under Details; installation commands and requested mode stay under Installation details. Entries for empty destinations remain visible when the CLI includes them. Confirmation uses the plan reference. The server rejects a changed plan; refresh and preview again. The UI offers no Skill Lab, local-agent chat or owner settings.

Every activation review, including Inbox candidates, repeats the current read-only scan above the plan. Findings show severity, rule, file, line and matched text. A successful activation receipt repeats the high-finding count from that review. Activation follows the CLI scan policy; proposal approvals block high findings. Scan text is at least 13 px and high-finding text uses the same accessible warning colours in the reader and review.

All pages and their header share a fluid, left-aligned content area up to 1600 px wide. Sidebar footer labels wrap inside the rail.

In Skills, click Status, Author, Library, Version or Installations in the table header to sort ascending or descending, or check values to filter. Values within a column match any; columns combine with the search and existing Filters menu. No checked values means all values. Status and Installations use the same selections in Filters. Clear search and filters resets column filters too. Status and Library menus offer Group by this column; Group Skills returns to No grouping. Grouping sorts by that column, and each group heading counts all filtered Skills in the group, across pages. Sorting happens before pagination; selection still covers the entire filtered result.

The selection bar's primary Actions button opens the reviewed actions for selected Skills. For a staged Skill, choose Activate this Skill in its reader or row menu to open the existing activation review. It does not install the Skill automatically.

The shared destination is labelled ~/.agents/skills (General agents). Its icon tooltip and selector menu details list Codex, Cursor, GitHub Copilot, OpenCode and Pi. The Skill reader dialog keeps its available viewport height while switching files. Bundle folders remain collapsible; indented guide lines connect nested entries and the file preview scrolls inside its panel.

The Skills header checkbox selects every Skill matching the current search and filters, across pages and Library groups. Its label states the filtered count; a mixed state means only some are selected. Clearing it preserves selections outside the current filter. The selection bar shows the total selected count.

Status labels are Active, Staged for review and Retired. Turn off returns an Active Skill to Staged for review. Retired appears only for manually deprecated Skills and does not prove installed copies were removed. Staged badges explain that the Skill and its scan findings need review before activation. Installation filters use Linked files, Copied files and Not installed; row menus name the agent affected by installation or removal.

Both Pack forms use the same naming rule: Use lowercase letters, numbers and hyphens, for example "team-review". The guidance stays visible and invalid names cannot open a review. Names are limited to 128 characters and cannot contain spaces, including at the ends.

Similar Skills in this Pack opens one description overlap check. Similar pairs link to both Skills so you can clarify when each is useful. A muted sentence explains that the check compares the most similar pairs by shared words and does not run your agents. The global top-50 limit can miss other pairs. Skill detail checks retain their coverage details.

Use Turn off in all agents to remove reviewed installations while keeping workspace files. After reactivation, Restore previous agents offers a separate installation review for the tools recorded in the most recent successful deactivation. This is an optional suggestion from local history, which can include previously empty destinations. No installation runs until you confirm its fresh plan; missing history shows no restore suggestion.

## Update Skills from their sources

On **Skills**, choose **Check for updates**, then **Check sources**. The check needs network access and fetches the GitHub sources of active and staged Skills without changing workspace Skills or installed copies. It never starts automatically. Local-folder and ZIP imports have no supported upstream origin for this batch.

Review each Skill's current version, added/changed/removed file counts, scan findings and installed copies to back up and re-sync. **Update N Skills** applies the whole batch with the checked plan reference and the same rules as the [CLI batch update](../reference/update-all.md). The receipt stays visible while the registry and installation audit refresh. Update counts and **Update available** chips last only for this app session; a new check replaces them.

### Troubleshooting source checks

Clone errors appear per source beside the successful checks and block the batch until resolved. High scan findings also block the entire batch; the UI offers no override. Review the finding and the displayed CLI commands with `--allow-findings "<reason>"` if appropriate. A changed source or workspace requires a fresh check and approval. Checks and updates have a five-minute server deadline; on a slow network or many repositories use the CLI and refresh the inventory before retrying a timed-out update. See [Security scan](../guide/security-scan.md), [Installation backups](install-targets.md#backups-before-overwriting-copies) and [Troubleshooting](troubleshoot.md).

## Import links and commands

In Inbox, paste a GitHub or skills.sh link, `example/repository`, or a supported install command into Source link or skills.sh command:

```text
npx skills add https://github.com/example/repository --skill your-skill
npx -y skills add example/repository --skill your-skill
pnpm dlx skills add example/repository --skill your-skill
bunx skills add example/repository --skill your-skill
```

Pitbox parses these as data and shows the resolved source and optional Skill below the field. It never runs the pasted command. Choose Review import, inspect the downloaded source and scan, then confirm the plan. For local ZIP or .skill archives use Or upload a file instead. A missing staged file asks you to upload it again.

## Action feedback and Packs

Failed actions keep their inline error and also show an error toast at the bottom right with the server message. A confirmed write shows a success toast when its receipt has no errors. Partial results remain errors. The review footer shows the current phase and elapsed seconds. Import previews have one honest phase, Downloading, unpacking and scanning the source, because the CLI does not send live progress events. During a write Close remains visible and disabled. Once a receipt arrives, Verifying the result covers the inventory refresh, then Done appears.

New Pack and Edit Pack keep Pack name and Description on separate full-width rows. An untouched name has no error state. After saving, Install this Pack in agents opens Choose harnesses with the Pack members selected. Export as repository reveals a copyable CLI preview command:

```text
pitbox pack export your-pack --repo <owner>/<name> --out <folder>
```

Replace the placeholders and follow [Publish a Pack](publish-a-pack.md). This button does not publish to GitHub. Delete Pack opens a red confirmation with its member count; only the Pack is deleted. Skills and installations stay untouched. Confirm deletion then opens the normal reviewed plan, whose final confirmation is also red.

Agent requests can be reviewed with unanswered optional questions. Blank answers are omitted when calling the CLI.

## Installations and Resolve

Installations shows one row per Skill and one status per available target folder: green In sync, yellow Missing / partly installed, blue Not in workspace and red Changed outside Pitbox / conflict. A muted dash means not installed for a staged or retired Skill. General agents is the shared folder read by Codex, Cursor, GitHub Copilot, OpenCode and Pi; its header explains those readers.

Search by name, select a target, then use the coloured status menu with counts. Counts follow the search and selected target; each Skill counts once under its worst state. Click Skill or target column headings to sort. Only the column headings stick inside the scrollable table. Skill names open their details. Manage in agents links to the Skill's agent management entry. Resolve and Bring into workspace open the copy review.

Resolve lists the workspace and every audited installed location. Pick the installed copy to compare, inspect changed file and line counts, and select files for a side-by-side diff with line numbers. The newer label uses file modification times, not version ancestry. Only changed hunks and nearby context are shown. Binary and oversized files have no content preview. Partial file lists or hunks carry visible notices; review omitted content separately before deciding. Text differing only by LF/CRLF line endings counts as unchanged and shows a muted note.

Keep workspace version previews `sync --replace-divergent`: review the target and backup folder, then confirm the plan. The CLI backs up the installed directory before replacing it. Decide later returns without writing. For a Skill not in the workspace, pick a copy and choose Bring this copy into the workspace; review its adoption plan and scan. Multiple unmanaged copies can be compared against one another before adoption. Installed files stay untouched during adoption.

For a governed Skill, choose **Keep this installed version** to preview `update <name> --from <audited-copy> --no-sync`. Review changed files, the SKILL.md diff, scan findings and any workspace-newer warning. Confirmation requires the matching plan reference. Material changes bump the workspace version and record a fresh scan while keeping lifecycle unchanged. Installed copies stay untouched and are now older; the receipt links to **Manage in agents** for a separate installation plan. Identical content keeps its version. Unknown paths, aliases instead of realpaths and another Skill's copy are refused. Copies outside supported target folders cannot be replaced with the workspace version from the UI.

## Review agent requests

In Inbox, choose Agent requests, then Review. Read who requested the change, why, and any questions. A file proposal shows the shared file diff, followed by scan findings ordered by severity. The scan also remains visible when high findings block approval. High findings require revision or the separately reviewed CLI override; the UI never bypasses the scan gate.

Choose Apply these files, inspect the plan with its exact destination and lifecycle, then confirm. A new Skill is staged. An existing Skill is updated in place and keeps its lifecycle, as stated in the CLI plan. After success a toast confirms the change. If installed copies exist, a notice links to Installations to review their older contents. Approval of lifecycle and sync requests records the decision and explains the separate next command; it does not execute that command.

### Troubleshooting copy and request reviews

- Unknown target or unaudited path: refresh Installations and select a currently audited copy. Browser requests cannot compare arbitrary filesystem paths.
- Comparison unavailable: a copy may have moved or become a link; refresh and inspect the current locations.
- Partial diff or unavailable scan: inspect the omitted files or resolve the scan error before confirming a write.
- Changed proposal or target: obtain a fresh plan. A previous plan reference cannot authorize changed files.

## Manage Skills in agents

Select Skills, then choose **Actions > Manage in agents**. A Skill row menu, its detail Install button and a Pack row open the same **Choose harnesses** table. Pack members appear beneath a Pack heading; its checkbox toggles all eligible members in that column. General agents names its five readers in the header tooltip: Codex, Cursor, GitHub Copilot, OpenCode and Pi.

Rows are Skills and columns are available install folders, with their exact paths. Checked means installed now. Change individual checkboxes; the live summary shows `+N installs, -M removals` per folder. For a staged or retired Skill, an existing checked cell can be unticked to remove its verified copy without changing lifecycle. Empty cells stay disabled with **Activate first**; the activation action opens the existing review. A target absent from the Skill's declared harnesses is disabled. A changed installed copy links to Installations for resolution.

**Review changes** previews only changed cells. One dialog shows Removals and Installations, their exact CLI plans, shared-folder effects and double-visibility warnings. **Confirm** applies removals first, then installations, each with its own reviewed plan reference. If an operation fails, subsequent operations do not run. Results and errors remain in the dialog and also appear as a toast. Refresh and create a fresh review after partial failure. Removing a target installation keeps the Skill's lifecycle unchanged.

For command-line equivalents, see [Choose install folders](install-targets.md).

## First run

If your workspace is empty or contains only the example `pitbox` Skill, and an audit finds installed Skills outside the workspace, the Skills page offers **Bring them in as staged Skills** and **Later**. Later receives initial focus and remembers dismissal in this browser. Installations continues to list those Skills.

Bring them in previews `pitbox adopt --all`: the number to stage, skipped names with reasons and any remaining batch count. Identical copies are grouped; conflicting copies are skipped so you can choose a copy in Installations. Confirm stages the reviewed batch. Installed files stay untouched. Review and activate staged Skills before choosing install folders.

See [Create a workspace](../getting-started/create-a-workspace.md) for terminal onboarding and batch limits.

## Edit a Skill

Open a Skill. **What it does** shows its frontmatter Name and Description; the pencil beside Description edits only that trigger field. Available agents, Pack links and the recorded Source follow. **Files**, **Security scan**, and **Source and provenance** start collapsed. The scan header keeps severity counts visible: low uses blue, medium amber, high red.

Expand **Files**, select a text file and choose **Edit file**. Write Markdown or plain text in the monospace editor; **Preview** uses the existing safe Markdown renderer. Regular UTF-8 text files up to 256 KiB are editable. Linked, binary and oversized files remain read-only.

Choose **Review save** to enter the embedded review in the same dialog. **Back** returns to the draft without discarding it. Inspect the unified diff, security findings and patch version, then **Confirm changes**. Saving preserves lifecycle, rescans the bundle and records the operation. A stale plan requires a fresh review. High findings block saving; see [Edit reference](../reference/edit.md) for the explicit CLI override.

After saving, **Update it in the agents where it is installed?** lists only detected installed targets. **Yes, review agent updates** prepares a separate sync plan for those exact targets. Closing the result leaves installed copies unchanged.

Leaving a dirty editor, closing its Skill dialog or navigating to another page asks **Discard your unsaved changes?**. Closing the browser tab uses the browser's native unsaved-change warning.

See [Edit reference](../reference/edit.md), [Security scan](../guide/security-scan.md) and [JSON contract](../reference/json-contract.md) for limits and failure handling.

## Browser protections

All API routes reject browser requests marked cross-site or same-site before starting a CLI process. Host and peer checks limit access to loopback. Writes also require an exact matching HTTP Origin, an accepted content type and a bounded Content-Length. All responses, including `/_nuxt/` static assets, prevent framing and MIME sniffing and omit referrers. These protections complement the local listener; this app is not a hosted service.

A deactivated bundle can be reactivated in its existing `skills/active/` folder after reviewing a fresh activation plan. Its nested members may already be active or be in-progress; active members keep their files and lifecycle. Installation remains a separate reviewed action. Deactivation previews mark empty destinations as `already-absent`, in both the CLI and the UI.

Empty Inbox tabs explain how to add a source or connect an agent. An empty installation filter offers Clear filters; candidate searches offer Clear search and Add a source.

Connect your agent starts with what the connection enables and a Copy command button. Expand Terminal setup and confirmation for installation prerequisites and the separate apply command.

The Skills refresh, Refresh audit and Refresh inbox announce Updated just now after all reads succeed. Failed refreshes keep their error and retry guidance.

On phones, the installation search takes a full row and filters wrap below it. Inbox tabs wrap their labels, and the source URL field uses its own row.

## Troubleshooting

- **A local path was pasted as a source:** use Or upload a file for ZIP or .skill archives. The link field accepts supported links, repository shorthand and the commands shown above.
- **Staged file unavailable:** upload the archive again, then review its import.
- **Staged file already exists (409):** uploads never overwrite an archive with the same filename in `ingest/raw`. Open **Staged files** and choose **Review import** for the existing archive. If you need to upload different contents, rename the local ZIP or .skill file and select it again. Refreshing the Inbox or reloading the page does not remove an existing staged file. Uploading only stages the archive; import and activation still require review.
- **Request questions:** blank answers are optional; enter an answer if needed, then request a fresh review.

- **No workspace found:** run `pitbox init <path>`, enter that directory, or set `PITBOX_ROOT` to an existing workspace.
- **Package directory cannot be a workspace:** create or select a workspace outside the installed package. Changing the path through an alias does not bypass this check.
- **Port unavailable:** omit `--port` for a free port, or choose another number from 1 to 65535. Non-loopback `--host` values are refused.
- **Browser did not open:** open the printed URL manually. The server can still be running.
- **403 response:** use the printed HTTP URL directly. Embedding the app in another site, cross-site API calls and writes without a matching Origin are refused.
- **Built UI missing in a source checkout:** use Node 22.20+ for the build, run `npm ci --prefix ui`, then `npm run build --prefix ui`. Installed release packages already include the output.
- **Nothing installed yet:** open Skills and choose Install to review your first installation. Deactivated Skills need Activate this Skill before Install becomes available again.
- **Agent changes stopped:** inspect the receipts; remaining operations did not run. Refresh the audit and review again.
- **Changed outside Pitbox:** follow the cell link to Installations and resolve the copy before changing its checkbox.
- **Plan changed:** refresh the affected view and request a fresh preview before confirming.

## Related

- [Quickstart](../getting-started/quickstart.md)
- [Sync Skills](sync-skills.md)
- [Connect agents](connect-agents.md)
- [JSON contract and plan references](../reference/json-contract.md)
