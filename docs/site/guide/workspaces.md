---
title: Workspaces, one or many
description: Choose a workspace location, switch safely between separate collections, and share reviewed Skills with a team.
navigation:
  group: Guide
  order: 7
---

# Workspaces: one or many

Use one workspace unless collections must stay in separate repositories. Separate workspaces do not isolate agent installations.
A workspace is your Git repository of reviewed Skill sources. Start with one workspace per person and organize it with categories, tags and Packs.

## When another workspace makes sense

Keep separate workspaces when the contents need separate Git histories:

- Work and personal Skills that must not share a repository.
- Customer collections that must stay separate.
- A team repository you clone and work on with others.
- A disposable collection for testing imports or edits.

Separate workspace folders do not isolate agent installations. Never sync two workspaces into the same agent folder.
Global folders belong to your operating-system user. Two workspaces can write the same Skill name there.
v0.1 does not warn about competing workspace ownership or lock writes across workspaces.
An ownership warning is planned for v0.2. Drift detection does not establish ownership.

For testing installations, use an isolated operating-system home or account.
Before changing which workspace manages an existing folder, inspect status and audit results, preserve wanted edits and review a deliberate handover.
See [global sync limits](../how-to/sync-skills.md#one-workspace-owns-the-global-skill-set).

## Why the default is visible

`~/pitbox` holds your work: Skill files and Git history that you open, edit and commit.
It is visible so you can find it in your file manager and normal directory listings.
Hidden folders such as `~/.claude` hold tool-managed state. A Pitbox workspace is user content.

You can choose any path, including `~/.pitbox`, with `pitbox init <path>`.
`init` also records the workspace as your default, so the CLI and agents find it from any folder. Run `pitbox init <path>` on an existing workspace to make it the default; its Skills do not change.
For example, preview creation in your own project folder, then confirm in the terminal:

```bash
pitbox init ./my-skills
cd ./my-skills
pitbox status
```

`init` creates the example Skill and, when Git is available, initializes a repository. It installs nothing into agents.
See [Create a workspace](../getting-started/create-a-workspace.md) for the generated files.

## How Pitbox finds a workspace

The CLI, local UI and MCP server use this order:

1. `PITBOX_ROOT`, if set. It must point to a marked workspace. An invalid value stops discovery; Pitbox never silently falls back.
2. Starting at the current working directory, walk upward to the nearest workspace marker.
3. The default workspace that the last `pitbox init` recorded in `~/.config/pitbox/workspace.json` (or under `XDG_CONFIG_HOME`, or `PITBOX_CONFIG_DIR`). A pointer to a folder that is no longer a workspace is ignored.
4. Try `~/pitbox`. No other home-directory path is a fallback.

The marker is a line `product: pitbox` in `registry/skills.yaml`.
The directory name alone does not make it a workspace. If nothing matches, create one with `pitbox init` or point to an existing workspace.

Text previews and applies show `Workspace: <path>` first. When the current directory selects a different workspace from the recorded default, Pitbox names both paths in a warning. JSON callers see `workspace-not-default` in `warnings`. Run from the intended workspace or set `PITBOX_ROOT` to select it explicitly.

## Switch workspaces

With `PITBOX_ROOT` unset, change into the workspace you want:

```bash
cd /path/to/your/workspace
pitbox status
```

Or set an absolute path for commands launched from other folders. In bash or zsh:

```bash
export PITBOX_ROOT=/path/to/your/workspace
pitbox status
# Return to current-folder discovery:
unset PITBOX_ROOT
```

In PowerShell, for the current session:

```powershell
$env:PITBOX_ROOT = 'C:/path/to/your/workspace'
pitbox status
# Return to current-folder discovery:
Remove-Item Env:PITBOX_ROOT -ErrorAction SilentlyContinue
```

An existing `PITBOX_ROOT` always wins over `cd`. Check it when a command shows the wrong collection.
Review the workspace source and exact target folder in every sync plan.

## Bind agent connections to one workspace

Set `PITBOX_ROOT` explicitly for each MCP or plugin connection so it uses the intended workspace regardless of the agent's working folder.
`pitbox connect` records this binding in the client's MCP entry.
Native plugins otherwise use normal discovery where supported; Hermes requires the variable.

Changing directories in your terminal does not change an already running agent's environment or a saved MCP entry.
Review an existing connection before switching it, update the workspace binding and restart the client.
`connect` refuses to overwrite a different existing entry.
See [Connect agents](../how-to/connect-agents.md) and [Install plugins](../how-to/install-plugins.md) for each client's setup.

## Work with a team

Clone the team's workspace repository instead of initializing a second copy of it.
Replace the remote and destination with the team's reviewed choices:

```bash
git clone <your-team-workspace-remote> ./team-skills
cd ./team-skills
pitbox doctor
pitbox status
```

Use Git review to agree on source changes. Each person chooses their own local install targets; cloning does not install Skills.
Scan receipts, settings, requests and installation observations stay local.
Private Pack definitions are ignored by Git by default, so cloning alone does not restore them.
Follow [New machine setup](../how-to/new-machine.md) for local state and deliberate private Pack backups.

Use Packs to share a selected set of Skills as a separate repository: `pitbox pack publish` creates it as a private GitHub repository (public only on your explicit request).
Recipients can install a published Pack with `pitbox add <owner>/<repo>` for review in their own workspace, or without Pitbox.
Exporting does not grant rights to private or external content. Review source permissions and publication eligibility before sharing.
See [Create and publish a Pack](../how-to/publish-a-pack.md).

Related: [Core concepts](core-concepts.md), [Installation](../getting-started/installation.md), [Sync Skills](../how-to/sync-skills.md).
