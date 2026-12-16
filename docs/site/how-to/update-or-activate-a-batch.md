---
title: Update or activate a batch
description: Review and confirm one batch of upstream updates or clean Inbox activations.
navigation:
  group: How-To
  order: 105
---

# Update or activate a batch

Review the proposed changes and blocked Skills, then confirm once with the plan reference. Replace PLAN_REF with the value from that preview.

## Update and refresh Active installations

```bash
pitbox update --all --check --json
pitbox update --all --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

This checks GitHub-sourced Active and Off Skills. Changed Active Skills refresh their existing eligible installations in the same plan. Off Skills stay Off. To review an update for one Inbox Skill, run `pitbox update your-skill`.

## Update source and sync later

```bash
pitbox update --all --no-sync --check --json
pitbox update --all --no-sync --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

Use [Sync Skills](sync-skills.md) to roll out the updated source later.

## Activate clean Inbox Skills

```bash
pitbox activate --clean-inbox --json
pitbox activate --clean-inbox --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

The preview shows eligible Inbox bundles and the reason each blocked bundle stays in Inbox. High findings without approval for the current files block the whole bundle. Activation makes eligible Skills findable by connected agents. To load one Skill where you use it often, choose the agent target and preview `pitbox sync <name> --target <agent>`.

## Activate and install a whole Source

Every Inbox Skill of one Source (a repository, folder or archive), then every Active Skill of that Source:

```bash
pitbox activate --source owner/repo --json
pitbox activate --source owner/repo --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
pitbox sync-all --source owner/repo --target claude-code --json
pitbox sync-all --source owner/repo --target claude-code --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

Use the `source_id` from `pitbox status --json` for a local folder or archive. If a Skill joins or leaves the Source between preview and apply, the apply stops with `plan-stale`. To import, activate and install in one reviewed plan instead, see [Install a whole Source](install-a-whole-source.md). In the app the same step is **Review N Skills** in the Inbox, then **Activate N Skills** and **Install in agents** ([Use the local UI](use-the-local-ui.md#review-new-skills-in-the-inbox)).

## Troubleshooting

If the CLI reports a stale plan, run the same preview again and review its new reference. Run `pitbox scan your-skill` for the findings. Resolve them, or name the Skill and accept them after review in a terminal: `pitbox activate your-skill --accept-findings`, then apply with `--yes --expect PLAN_REF` and type `yes` when asked. Clean Inbox and `--source` activation never accept findings.

See [Update all](../reference/update-all.md) for batch output and [Security scan](../guide/security-scan.md) for finding severity.
