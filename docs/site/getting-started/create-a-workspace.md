---
title: Create a workspace
description: Run pitbox init to create a Git-versioned workspace, then preview adding a Skill to one agent.
navigation:
  group: Getting Started
  order: 30
---

# Create a workspace

Install the CLI first using [Installation](installation.md). Creating an empty workspace does not install Skills in agents or fetch the sync installer.

> `pitbox init [path]` turns an empty or new folder into a working Pitbox workspace in one step. It never writes into an agent.

A workspace is the folder that holds your Skills, the registry and your settings. Every other command finds it from `PITBOX_ROOT` (must be a marked workspace), or by searching upward from the current directory for the `product: pitbox` marker, or from [the default workspace](../guide/workspaces.md#how-pitbox-finds-a-workspace) that `init` records, or from a marked `~/pitbox`. You create it once, and the CLI and your agents find it from any folder.

## Create it

If you followed [Installation](./installation.md), `~/pitbox` exists already and you can skip this step: running `init` again on it reports `already a workspace`, changes nothing and exits with code 0.

```bash
pitbox init --yes
```

To use another folder, give its path, for example `pitbox init my-skills --yes`. Do this once per machine: a second workspace re-points the default, and one workspace manages the global agent folders.

Without `--yes`, `pitbox init my-skills` prints what it will create and asks for confirmation in a terminal; outside a terminal it prints the plan, writes nothing and exits with code 1, asking for `--yes`. With `--json` and no `--yes` it returns the plan as a preview envelope and writes nothing, like every other mutation (see [JSON contract](../reference/json-contract.md)).

Without a path, `init` uses `PITBOX_ROOT` when it is set, otherwise `~/pitbox`. Quoted `~/...` (and `~\...` on Windows) paths expand to your home folder. In a terminal this is the editable initial value of the path prompt. Scripts and agents use the same default directly: `pitbox init --json` previews it without prompting or writing.

`init` records the new folder as the default workspace. On a machine that already has a default workspace, it says that it re-points the default. One workspace manages the global agent folders of a machine; see [Workspaces](../guide/workspaces.md).

## Bring installed Skills into the workspace

Adopted Skills have no known upstream source, so **Check for updates** / `pitbox update --all` skips them until you [record a verified source URL and commit](../reference/adoption-selection.md#record-a-verified-upstream-source).

In the local app, open **Skills → Inventory actions → Bring installed Skills**
to select whole units before importing. Choose a source for divergent copies, compare
files, then review the strict scan and confirm the selected batch. See
[Select installed sources](../reference/adoption-selection.md#select-sources-in-the-app).

At the end of interactive init, Pitbox asks: `Found N Skills installed in your agents. Bring them into Inbox now? [y/N]`. No is the default. Yes opens the `adopt --all` preview with scan findings and asks for confirmation again. Installed files stay untouched.

Scripts choose `--adopt all|none` (default `none`), for example `pitbox init ./my-skills --adopt none --yes --json`. `--json` never prompts. With `--adopt all --yes`, creation is followed by a checked adoption preview and apply. If adoption fails, the workspace still exists; inspect the errors and run adoption again from that workspace. Without `--yes`, `--adopt all --json` previews creation and adoption without writing. Review that preview and pass its `data.plan_ref` as `--expect PLAN_REF` on confirmation.

You can import installed Skills later in one reviewed batch: preview with `pitbox adopt --all --require-plan --json`, then apply with `pitbox adopt --all --require-plan --expect <plan_ref> --yes --json`. Replace `<plan_ref>` with the preview's `data.plan_ref`. Byte-identical same-name copies collapse to one. Divergent copies and names already governed in the workspace appear under `data.skipped`; divergent copies include their paths so you can pass the chosen folder to adopt with `--path`. Each batch imports at most 500 Skills and reports `remaining`. Run it again for the next batch. Review newly imported Skills in Inbox before activation and installation.

Start with one to three Skills using `pitbox adopt` to list your installed Skills and `pitbox adopt your-skill --require-plan --json` to preview one. Then use the batch for the rest. Adoption leaves every installed copy intact. Activation and sync are separate steps: choose only the install folders you intend to manage, rather than syncing the whole collection into every agent. General agents is shared by Codex, Grok Build, OpenCode and Pi; see [install targets](../how-to/install-targets.md).

To leave problematic units out and choose reviewed divergent copies, first run
`pitbox adopt --all --catalog --json`. Its early catalog includes nested member
conflicts and per-source errors without normalizing every installed copy. Then use
[`--sources` for an explicit selected batch](../reference/adoption-selection.md).
The selection preview runs the content scan; the catalog alone does not.

## What it creates

```text
my-skills/
|-- .git/                          # git init and a first commit (skipped with a note if Git is missing)
|-- .gitattributes                 # `* -text`: Git stores every byte as written
|-- .gitignore                     # keeps private/, ingest/, local settings, logs and install snapshots out of Git
|-- REPO_MAP.md                    # generated overview
|-- registry/
|   |-- skills.yaml                # generated registry; marks the folder as a workspace
|   |-- pitbox.settings.json        # local preferences (ignored by Git)
|   `-- scan-state.json             # private scan receipts (ignored by Git)
`-- skills/active/
    |-- business/ creative/ engineering/ knowledge/ misc/ pm/ productivity/
    `-- meta/pitbox/                # example: the pitbox operator Skill
```

With Git installed, the new folder is its own repository with a first commit, and every later Pitbox write makes one commit; see [Workspace history](../guide/workspace-history.md). Without a Git identity, Pitbox commits with a local fallback identity and says so. Without Git, `init` and `doctor` say "no history, backups only".

`registry/skills.yaml` and `REPO_MAP.md` come from the same generator as `pitbox registry build`, so `pitbox registry check` passes right away. Agent target definitions come from the package defaults; copy one into `registry/` only when you want to change it.

The example Skill teaches an agent the current Pitbox commands, with a preview before every change. It is a normal governed Skill: edit it, deactivate it or delete it.

## Next steps

`init` prints the first import preview from the [Quickstart](./quickstart.md) (here for `~/pitbox`):

```bash
cd ~/pitbox
pitbox add anthropics/skills/frontend-design --install claude-code
```

The preview shows the scan findings and the folder the Skill would be installed into. For a different agent, choose its target from [Install targets](../how-to/install-targets.md). The optional `pitbox status` command lists the example Skill, and `pitbox ui` opens the local browser view.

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
