---
title: Keep your Skill habits
description: Install, create and edit Skills with your agent and register them in Pitbox.
navigation:
  group: Guide
  order: 24
---

# Keep your Skill habits

Use installed Skills in your agent as usual. Pitbox lets you review an installation or register work you have already done.

## Install a Skill from a source

Ask your agent to install the Skill. If the destination is unclear, the agent asks which agents should get it and defaults to the current agent. For example, preview a local Skill for Claude Code:

```bash
pitbox add ./your-skill --install claude-code
```

The plan covers import, activation and installation. Confirm once. In scripts, add `--json` for the preview and run the same command with `--yes --expect PLAN_REF`. Replace `PLAN_REF` with the value from `data.plan_ref`. The Skill is available in the selected agent as soon as it reloads its Skills.

## Register a new Skill you created in your agent

Create the Skill in its usual location, including when you use a skill-creator Skill. Once it works, preview:

```bash
pitbox adopt your-skill --activate
```

If you created it in an external source folder, use `pitbox adopt --path ./your-skill --activate`. Confirm the plan or apply the JSON preview with `--yes --expect PLAN_REF`. Pitbox saves a private, active copy in the workspace and leaves the original files untouched. Run `pitbox harness audit --skill your-skill` to check the installed copy. High findings block direct activation.

## Bring native edits into a governed Skill

Edit the installed copy as usual. Then preview an update using that copy as the source:

```bash
pitbox update your-skill --from claude-code
```

Name the agent by its target id (`pitbox diff your-skill --target claude-code` prints this command) or pass the agent folder. Review the diff and version bump, then confirm. The Skill keeps tracking its upstream: while the upstream is unchanged, `pitbox update your-skill` and `pitbox update --all` report local changes and nothing to update; when the upstream changes, `update --all` leaves the Skill out and `pitbox update your-skill` says that it replaces your local changes before you confirm. See [Update All](../reference/update-all.md#local-changes-and-the-upstream). Add `--no-sync` to the preview and apply if you want to review syncing as a separate step.

Use the Inbox when adding Skills without `--install`, importing in bulk, reviewing a whole Source or new Skill proposals.

## Keep agent output small

```sh
pitbox add your-org/your-repo --skill your-skill --install claude-code --brief
```

The brief response includes `plan_ref` and summarizes warnings by severity. If findings need review, run the preview again with `--json`; `--verbose` lists every finding and can be large. Use the reference from the reviewed preview in the apply command.

When a plan can replace local changes, brief output points to a read-only comparison or detailed preview. The warning gives the owner the reviewed apply command.

```sh
# replace PLAN_REF with the value printed above
pitbox add your-org/your-repo --skill your-skill --install claude-code --brief --yes --expect PLAN_REF
```

Pitbox can reuse the fetched Git source for ten minutes. It recomputes the plan before applying and checks that the bytes still match. If apply reports a failure, use its `op` with `pitbox ops show <op>` before deciding how to recover.

For an agent that repeatedly invokes Pitbox, set `PITBOX_OUTPUT=brief` in its process environment. Keep `--json` when a script or the local app consumes the full envelope. Ordinary terminal commands show text.


- [Output detail](../reference/json-contract.md#output-detail)
- [Scan guide](security-scan.md)
- [Quickstart](../getting-started/quickstart.md)
- [Install targets](../how-to/install-targets.md)
- [Review agent requests](../how-to/review-agent-requests.md)
- [CLI command reference](../reference/commands.md)
