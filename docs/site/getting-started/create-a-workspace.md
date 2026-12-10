---
title: Create a workspace
description: Run pitbox init to create a Git-versioned Pitbox workspace with one example Skill, then sync it and check status.
navigation:
  group: Getting Started
  order: 30
---

# Create a workspace

Install the CLI first using [Installation](installation.md). Creating an empty workspace does not install Skills in agents or fetch the sync installer.

> `pitbox init [path]` turns an empty or new folder into a working Pitbox workspace in one step. It never writes into an agent.

A workspace is the folder that holds your Skills, the registry and your settings. Every other command finds it from `PITBOX_ROOT` (must be a marked workspace), or by searching upward from the current directory for the `product: pitbox` marker, or from [the default workspace](../guide/workspaces.md#how-pitbox-finds-a-workspace) that `init` records, or from a marked `~/pitbox`. You create it once, and the CLI and your agents find it from any folder.

## Create it

```bash
pitbox init my-skills          # shows the plan and asks y/N in a terminal
pitbox init my-skills --yes    # creates it without asking
```

Without `--yes`, `init` prints what it will create and asks for confirmation in a terminal; outside a terminal it stops and asks for `--yes`. With `--json` and no `--yes` it returns the plan as a preview envelope and writes nothing, like every other mutation (see [JSON contract](../reference/json-contract.md)).

Without a path, `init` uses `~/pitbox`. Quoted `~/...` (and `~\...` on Windows) paths expand to your home folder. In a terminal this is the editable initial value of the path prompt. Scripts and agents use the same default directly: `pitbox init --json` previews it without prompting or writing.

```bash
pitbox init ./my-skills --yes --json
```

## Bring installed Skills into the workspace

Adopted Skills have no known upstream source, so **Check for updates** / `pitbox update --all` skips them until you [record a verified source URL and commit](../reference/adoption-selection.md#record-a-verified-upstream-source).

In the local app, open **Skills → Inventory actions → Bring installed Skills**
to select whole units before importing. Choose a source for divergent copies, compare
files, then review the strict scan and confirm the selected batch. See
[Select installed sources](../reference/adoption-selection.md#select-sources-in-the-app).

At the end of interactive init, Pitbox asks: `Found N Skills installed in your agents. Bring them into Inbox now? [y/N]`. No is the default. Yes opens the `adopt --all` preview with scan findings and asks for confirmation again. Installed files stay untouched.

Scripts choose `--adopt all|none` (default `none`). `--json` never prompts:

```bash
pitbox init ./my-skills --adopt none --yes --json
pitbox init ./another-workspace --adopt all --yes --json
```

With `--adopt all --yes`, creation is followed by a checked adoption preview and apply. If adoption fails, the workspace still exists; inspect the errors and run adoption again from that workspace. Without `--yes`, `--adopt all --json` previews creation and adoption without writing. Review that preview and pass its `data.plan_ref` as `--expect PLAN_REF` on confirmation.

You can import installed Skills later in one reviewed batch:

```bash
pitbox adopt --all --require-plan --json
pitbox adopt --all --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

Replace `PLAN_REF` with the preview's `data.plan_ref`. Byte-identical same-name copies collapse to one. Divergent copies and names already governed in the workspace appear under `data.skipped`; divergent copies include their paths and `Choose one copy: pitbox adopt --path <folder>`. Each batch imports at most 500 Skills and reports `remaining`. Run it again for the next batch. Review newly imported Skills in Inbox before activation and installation.

Start with one to three Skills using `pitbox adopt` to list your installed Skills and `pitbox adopt your-skill --require-plan --json` to preview one. Then use the batch for the rest. Adoption leaves every installed copy intact. Activation and sync are separate steps: choose only the install folders you intend to manage, rather than syncing the whole collection into every agent. General agents is shared by Codex, Grok Build, OpenCode and Pi; see [install targets](../how-to/install-targets.md).

To leave problematic units out and choose reviewed divergent copies, first run
`pitbox adopt --all --catalog --json`. Its early catalog includes nested member
conflicts and per-source errors without normalizing every installed copy. Then use
[`--sources` for an explicit selected batch](../reference/adoption-selection.md).
The selection preview runs the content scan; the catalog alone does not.

## What it creates

```text
my-skills/
|-- .git/                          # git init (skipped with a note if Git is missing)
|-- .gitignore                     # keeps private/, ingest/, local settings and logs out of Git
|-- REPO_MAP.md                    # generated overview
|-- registry/
|   |-- skills.yaml                # generated registry; marks the folder as a workspace
|   |-- pitbox.settings.json        # local preferences (ignored by Git)
|   `-- scan-state.json             # private scan receipts (ignored by Git)
`-- skills/active/
    |-- business/ creative/ engineering/ knowledge/ misc/ pm/ productivity/
    `-- meta/pitbox/                # example: the pitbox operator Skill
```

`registry/skills.yaml` and `REPO_MAP.md` come from the same generator as `pitbox registry build`, so `pitbox registry check` passes right away. Agent target and library definitions come from the package defaults; copy one into `registry/` only when you want to change it.

The example Skill teaches an agent the current Pitbox commands, with a preview before every change. It is a normal governed Skill: edit it, deactivate it or delete it.

## Next steps

`init` prints these steps when it finishes:

```bash
cd my-skills
pitbox status                                  # lists the example Skill
pitbox ui                                      # optional local browser view
pitbox sync pitbox --target claude-code     # preview; add --yes to install
git add -A
git commit -m "Initial Pitbox workspace"
```

Then bring in more Skills with `pitbox add <owner>/<repo>` or `pitbox ingest-from <source>` ([Quickstart](./quickstart.md); a whole repository is one Source) and install them as shown in [Sync Skills](../how-to/sync-skills.md).

## Existing folders

- A folder that already is a Pitbox workspace is reported as `already a workspace`; nothing changes, and the exit code is `0`.
- Any other non-empty folder is refused. Pick a new or empty folder.

## Related pages

- [Installation](./installation.md) for getting the `pitbox` command.
- [Quickstart](./quickstart.md) for importing and syncing a real Skill.
- [Commands](../reference/commands.md) for every command and its flags.
- [Core concepts](../guide/core-concepts.md) for workspace registry and agent folders.
- [Troubleshooting](../how-to/troubleshoot.md) for `init` errors.
