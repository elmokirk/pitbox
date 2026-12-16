---
title: User Flows
description: "What you can do with Pitbox, step by step, in the local UI and the CLI."
navigation:
  group: Guide
  order: 60
---

# User flows

Each flow below works in the local UI (`pitbox ui`) and in the CLI. Both compute the change as a plan first, and the apply is bound to the plan you saw (`--yes --expect PLAN_REF`). One case applies in one command: `add <source> --install <agent> --yes` for one Skill without High or Medium findings.

CLI examples use placeholders such as `<name>` and `a,b`. Replace them with your Skill names and choose targets already available on your machine. For the writes shown below, run the command first without `--yes`. A successful redirected text preview exits 0 and changes no workspace or installed files. Read its PLAN lines, scan findings, warnings, file differences and backup details, then copy its single final `Next:` command. That command includes `--yes --expect PLAN_REF` with the actual reference; a changed source or destination requires a fresh preview. Skip-only, already-absent and unchanged plans have no apply command. A blocked or invalid preview exits non-zero. `update --all` checks its recorded GitHub sources before offering an apply command; `--check` also shows this reviewed preview, and its `Next:` omits `--check`.

Skill-changing commands also preview and regenerate `registry/skills.yaml` and `REPO_MAP.md` after their main write succeeds, while the same workspace lock is held. Adoption, import, activation, deactivation, editing, upstream updates and provenance/tag changes normally need no separate rebuild. If a projection fails, the canonical change stays saved: text output and the JSON receipt's `warnings` name the failure and the recovery command, `pitbox registry build --yes`. Fix the cause first; projection actions report `written` only for files actually saved. Installation-only changes do not change these source projections. Use `pitbox registry check` to verify them; if you edited workspace files outside Pitbox, preview `pitbox registry build` to repair stale projections. See [Commands](../reference/commands.md), [Create a workspace](../getting-started/create-a-workspace.md) and [Sync Skills](../how-to/sync-skills.md).

## App layout

The sidebar and main content fill the window up to 1920 px, then stay centred. Main content uses all remaining width. Below 1280 px the sidebar starts as icons with tooltips. Use **Expand sidebar** or **Collapse sidebar** in the header at any size; the manual preference is saved in this browser. Without a saved choice, the sidebar follows the window width. A saved manual choice takes precedence, including in narrow windows. **Status legend** explains the lifecycle labels. Selects and dropdown controls share the same indicator and show a focus ring when open.

Agent and install target labels show a logo and short name throughout the UI, including filters, change summaries and receipts. Compact installation marks keep an accessible name. Folder paths stay behind an information icon; reviews show exact destinations on a separate muted line. CLI output is unchanged. Change summaries distinguish `+1 install` and `-1 removal` from plural counts. Dialog actions have at least 8px between buttons and 12px after a summary or status.

## Words

| Word | Meaning |
|---|---|
| Workspace | Your Git-versioned Pitbox folder. It holds the one canonical copy of every Skill. |
| Off | Workspace source stays active with `enabled: false`. The Skill is excluded from installation and update rollout. Review activation to turn it on, then review sync separately. |
| Inbox | In the workspace, waiting for your review (`lifecycle: inbox`). Activate before installing anywhere new; previously installed copies (for example through `adopt`) stay as they are. |
| Active | Allowed to be installed (`lifecycle: active`). |
| Retired | Manually marked `lifecycle: deprecated`; kept and blocked from new installs. Existing copies may remain. |
| Install target | A Skills folder Pitbox writes to: Claude Code (`~/.claude/skills`), General agents (`~/.agents/skills`, read by Codex, Grok Build, OpenCode and Pi), and the own folders of Pi, OpenCode and Grok Build when those agents are set up on your machine. |
| Source | Where Skills came from: a GitHub repository, a skills.sh entry, a folder, a ZIP or `.skill` upload, an agent folder or an agent proposal. Set automatically; the Inbox review groups by it. |
| Bundle | A Skill that uses its nested Skills itself, so it activates, installs and is removed as one block. |
| Pack | Your own named collection of Skills from any Sources. Installing a Pack installs its members; you can publish it as its own GitHub repository. |
| Remove | Delete the workspace Skill and its managed global copies after backing them up. Use [`pitbox project remove`](../how-to/project-skills.md#remove-a-skill-from-this-project) for project copies. |

## 1. Bring your installed Skills into Pitbox

```mermaid
flowchart TD
  A[npm i -g @pitbox/cli] --> B[pitbox init ~/pitbox]
  B --> C{Bring your installed Skills into Pitbox?}
  C -- "Later (default)" --> D[Installations lists them as Not in your workspace yet]
  C -- "Yes in CLI init" --> E[Preview: identical copies grouped, differing copies skipped]
  C -- "Bring installed Skills in the app" --> S[Select whole units and choose differing sources]
  S --> R[Review selected units and strict scan]
  R --> F{Confirm}
  E --> F
  F -- yes --> G[Selected Skills copied into Inbox. Your installed files stay untouched]
  F -- no --> D
  D --> H[Pick one: Bring into workspace]
  G --> I[Review a Skill, then Activate this Skill]
  H --> I
```

- UI: on first start the Skills page offers **Bring installed Skills** or **Later**. **Bring installed Skills** opens the full installed-source catalog with nothing selected. Choose whole units and sources, then review the strict scan and confirm.
- CLI: `pitbox init --adopt all` previews workspace creation and the adoption plan together, including skipped differing copies and scan findings. Copy its final `Next:` command to create the workspace and copy Skills into Inbox. Or later `pitbox adopt --all`; one at a time `pitbox adopt <name>` or `pitbox adopt --path <folder>`.
- CLI adoption without a selection skips differing copies. In the app, compare and choose a source before reviewing the selected batch. See [Select installed sources](../reference/adoption-selection.md).

## 2. Add a Skill from a source

```mermaid
flowchart TD
  A[Paste a GitHub link, skills.sh link, owner/repo or an npx skills add command] --> C[Pitbox shows what it will import]
  B[Or upload a ZIP or .skill file] --> D
  C --> D[Preview: download, unpack, security scan]
  D --> E[Review files and scan findings]
  E --> F{Confirm}
  F -- yes --> G[Skills in Inbox, grouped by Source]
  G --> H[Review N Skills: all preselected, deselect what you skip]
  H --> I[Activate N Skills, Review the risks for High findings]
  I --> J[Install in agents: exactly the activated Skills]
```

- UI: **Add a source** on Skills or **Inbox → Sources**. `npx skills add https://github.com/<owner>/<repo> --skill <name>` is understood as is; nothing you paste is executed.
- UI file upload: choose a ZIP or .skill file, check the displayed filename, then select **Upload and review**. Pitbox uploads the file and opens its import review immediately. Confirm that review to import the Skill into Inbox. A failed upload keeps your selection for retry.
- CLI: `pitbox add <owner>/<repo>` stages every Skill of the Source individually; `pitbox ingest-from <link-or-file> --skill <name>` imports one (omit `--skill <name>` to review every Skill in the source). Pitbox never asks "bundle or flat" and never generates a combined Skill that wraps the others.
- CLI, one reviewed step from Source to agent: `pitbox add <owner>/<repo> --install <agent>` stages, activates and installs. If a Skill has High findings, the preview marks it as skipped; to accept the findings, repeat the command with `--accept-findings` in a terminal and confirm there. Step by step: `pitbox activate --source <owner>/<repo>` then `pitbox sync-all --source <owner>/<repo> --target <agent>`. See [Install a whole Source](../how-to/install-a-whole-source.md).
- Finding badges and summary counts use blue for low, yellow for medium or warning, and red for high or critical. The same colours appear in Skill details, import reviews, activation reviews and agent request reviews.
- UI review: **Inbox → Review N Skills** opens one list grouped by Source (the repository, upload or folder the Skills came from), collapsed, with every Inbox Skill preselected. One checkbox selects or clears a whole Source; expand it to choose single Skills, search inside it and page through large Sources (counts read selected / matching / total). A searched Source checkbox selects only the matching Skills. Your deselections survive a page refresh. A Bundle shows as one row with its nested Skills listed read-only. Skills without a recorded Source each get their own group, **Source not recorded**, named after their folder. **Activate N Skills** in the selection bar opens one reviewed plan; the receipt offers **Install in agents** for exactly the Skills it activated, in reviewed plans of up to 100 Skills with one combined result.
- Review scan findings before activation. Activation and installation block unaccepted High findings. In the app, **Review the risks** shows each finding and lets you accept or skip it for exactly the reviewed files; in the CLI the same step is `--accept-findings`. The operator Skill asks agents to show High findings and hand you the command; accepting needs an interactive confirmation in a terminal by default ([trust model](trust-model.md)). Strict sync also blocks stale receipts. See [Security scan](security-scan.md).

## 3. Choose where Skills are installed

```mermaid
flowchart TD
  A[Select Skills or a Pack] --> B[Actions: Manage in agents]
  B --> C[Table: Skills x install targets, ticked where installed now]
  C --> D[Tick to install, untick to remove]
  D --> E[Summary: +installs, -removals per target]
  E --> F[One review with exact paths]
  F --> G{Confirm}
  G -- yes --> H[Activate Skills from Inbox, remove copies, then install; receipt and notification]
```

- Select a target for a Skill in Inbox to review its activation and installation together. Disabled cells explain incompatible targets or copies changed outside Pitbox (resolve those in Installations).
- Use the row menu **Manage in agents** for removal; untick the target and confirm the reviewed plan. Linked target folders show **Same folder as General agents** (or the target name), count once and must be managed through that folder.
- Unticking General agents removes the Skill for Codex, Grok Build, OpenCode and Pi at once; the review says so. If a Skill sits in General agents and in an agent's own folder, the review warns that the agent sees two copies.
- To delete a Skill from the workspace, choose **Remove from workspace** in its row menu, on its detail page or in the selection bar's **Actions** menu. CLI: `pitbox remove <name>` or `pitbox remove --source owner/repo`. See [Remove a Skill](../how-to/remove-a-skill.md).
- CLI: `pitbox sync-all --skills a,b --target claude-code,pi` previews installation; `pitbox deactivate-selected --skills a,b --harness pi` previews removal from Pi only. Each prints PLAN lines and the exact apply command in its final `Next:` line. See [Choose install folders](../how-to/install-targets.md).

- Only for one project: CLI `pitbox project install <name>` copies the reviewed Skill into the project's `.claude/skills` or `.agents/skills`; `pitbox project status` checks it. No UI yet. See [Project Skills](../how-to/project-skills.md).

## 4. Curate and share Packs

```mermaid
flowchart TD
  A[Select Skills] --> B[Actions: Save as Pack]
  B --> C[Name, description, similar-Skills check]
  C --> D[Review and save]
  D --> E[Install this Pack in agents: flow 3]
  D --> F[Publish to GitHub: private unless you choose public]
  F --> G[Review the plan: copied or referenced members, visibility, repository]
  G --> H[Teammates: pitbox add owner/repo --install their agents]
```

- Deleting a Pack asks twice and deletes only the Pack; its Skills and installations stay.
- CLI: `pitbox pack create <name> --members a,b`, `pitbox pack update <name> --members a,b`, `pitbox pack delete <name>`, `pitbox pack export <name> --repo <owner>/<name> --out <folder>` (folder only), `pitbox pack publish <name> --repo <owner>/<name>` (creates or updates a private GitHub repository through `gh`; add `--public` only on purpose). See [Publish a Pack](../how-to/publish-a-pack.md).

## 5. Keep installations healthy

```mermaid
flowchart TD
  A[Installations: one row per Skill, coloured status per target] --> B{Status}
  B -- In sync --> Z[Nothing to do]
  B -- Missing or partly installed --> M[Manage in agents: flow 3]
  B -- Not in your workspace yet --> N[Bring into workspace: flow 1]
  B -- Changed outside Pitbox --> R[Resolve]
  R --> H[Header: locations, newer copy, changed files and lines]
  H --> D[Side-by-side diff per file]
  D --> C{Choose}
  C -- Keep workspace version --> P1[Replace the installed copy; the old one is backed up]
  C -- Keep this installed version --> P2[Update the workspace from that copy]
  C -- Decide later --> Z
```

- Copies that differ only in line endings (CRLF and LF) count as the same.
- CLI: `pitbox harness audit`, `pitbox diff <name> --target <id>`, `pitbox sync <name> --target <id> --replace-divergent`, `pitbox update <name> --from <installed-copy>`.

## 6. Review what your agents propose

```mermaid
flowchart TD
  A[An agent proposes a Skill change through MCP] --> B[Inbox: Agent requests]
  B --> C[Who, why, questions]
  C --> D[Diff of the proposed files and scan findings]
  D --> E{Decide}
  E -- Approve --> F[Files applied to the workspace copy and rescanned]
  E -- Deny --> G[Recorded with your reason]
  F --> H[Installed copies are now older: roll out with flow 3 or 5]
```

- Lifecycle, sync and remove requests apply in one step: the approval shows the plan of the requested action and applies it, and the request reads `result: applied`.
- An `install-source` request (an agent asks to install a published Pack or a GitHub Source in named agents) is different: choose **Review installation**, and the approval runs the same reviewed `add --install` plan. If Skills have High findings, the review lists them and you accept them with a checkbox (CLI: `pitbox requests approve <id> --accept-findings`). A request never carries an acceptance.
- High findings block approval unless you record a reason (`--allow-findings`).
- CLI: `pitbox requests list`, `pitbox requests show <id> --diff`, `pitbox requests approve <id>` or `pitbox requests deny <id>`. See [Review agent requests](../how-to/review-agent-requests.md).

### CLI preview recovery

Local edits briefly retry a busy Windows directory rename while keeping the reviewed plan and existing rollback. If the folder stays busy, the edit fails safely; finish the competing operation and preview again.

- A preview writes no Skill or install files. Apply the displayed `Next:` command only after reviewing it.
- If `Plan changed` appears, run the original preview again and review the new plan.
- `sync --replace-divergent` works in text mode without `--require-plan` or `--json`. Its apply command keeps `--replace-divergent` and adds the required `--expect`. The replaced copy is backed up.
- `activate <name> --json` previews activation; `activate <name> --yes --expect PLAN_REF` applies it (replace PLAN_REF with `data.plan_ref` from the preview). See `activate --help`.

## Review Skills in Inbox and Pack members in one dialog

In **Manage in agents**, select a target for a Skill in Inbox to activate and install it together.
The review lists **Activate** (with scan findings), **Removals**, then **Installations**.
One confirmation runs that order. Each activation has its own CLI plan reference;
the flow stops on the first failure and shows completed receipts. A failed later
step does not undo earlier steps. Review again before continuing.

Choose **Actions > Activate selected** to activate without installing. Already
active Skills are ignored and listed. Go Back from review to adjust your choice.
The review and result replace the previous step in the same dialog.

Column headings show agent marks and names. Focus or hover the information button
for the folder path. General agents lists all four readers. Green counts add
installs; red counts remove copies; unchanged targets are hidden.

New and edited Packs use a scrollable member table. Filter by name or description,
use **Selected only** to check membership, and review before saving. Saving does
not install members. The result and the **Share as repository** row action show
the repository field, **Private** or **Public** (private is the default) and the
buttons **Publish to GitHub** and **Export**. Both open a reviewed plan that shows
which members are copied or referenced before anything is written or pushed.
**Copy agent prompt** lets your agent collect the repository details instead and
wait for your confirmation.

In an interactive terminal, this command asks for missing repository and output
values, shows the export preview, then asks whether to apply it:

```bash
pitbox pack export your-pack
```

The default output is `./your-pack-pack`. `--json`, redirected input/output and
explicit `--yes` keep the required-flag and plan-reference checks. If export cannot
run without those flags, use the explicit form in [Publish a Pack](../how-to/publish-a-pack.md).
If source bytes or an install destination change during review, return to Choose
and request a new review. See [Install targets](../how-to/install-targets.md) and
[Local UI](../how-to/use-the-local-ui.md).
