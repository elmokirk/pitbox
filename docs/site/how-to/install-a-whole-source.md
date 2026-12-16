---
title: Install a whole Source
description: Bring a whole Source or published Pack into your agents in one reviewed step, including High findings.
navigation:
  group: How-To
  order: 55
---

# Install a whole Source

A Source with many Skills is a repository or folder, for example `owner/skills` on GitHub or a published [Pack](publish-a-pack.md). Pitbox stages every Skill, activates it and installs it in your agents with one reviewed plan. All its Skills share one Source ID (`source_id`), so you can activate or install them together later.

## Install in one step

```bash
pitbox add owner/skills --install claude-code --brief
# replace PLAN_REF with the value printed above
pitbox add owner/skills --install claude-code --yes --expect PLAN_REF --brief
```

When no Skill has a High finding, this is all. Agents follow the same recipe from the operator Skill and the MCP server instructions.

## When a Skill has High findings

High findings can mean a prompt injection hidden in a Skill. Without an accepted decision on its findings, Pitbox does not activate such a Skill; accepting needs an interactive confirmation by default ([trust model](../guide/trust-model.md)):

- The preview marks it `will_skip: "scan-high"` and plans no activation or installation for it. The other Skills stay in the plan.
- The apply installs the others, leaves the flagged Skill in the Inbox and exits 1. Brief output names `done` and `skipped`.
- If every Skill is blocked, brief output says `Nothing to apply: N blocked by High findings` and offers no plan reference.

To install the flagged Skills too, read the findings first. The brief `did` names only the Skills the apply takes (`Installs 3 Skills: alpha, beta, delta; gamma stays in the Inbox`), and `warn` names each High finding as `gamma: prompt-injection SKILL.md:8` (three at most, then `+N more`). The same preview with `--json` lists every finding by rule, file and line, never with excerpts. To see the flagged lines, open the Inbox review or run `pitbox scan gamma` yourself; an agent should ask you to do this instead of running it, which keeps the flagged text out of its context; Pitbox cannot stop an agent with a shell from running it. If you accept them, run these two commands yourself in a terminal; the apply asks you to type `yes` before it records the acceptance:

```bash
pitbox add owner/skills --install claude-code --accept-findings --json
# replace PLAN_REF with the value printed above
pitbox add owner/skills --install claude-code --accept-findings --yes --expect PLAN_REF
```

The apply records your acceptance for exactly the reviewed bytes, activates and installs every Skill. If any file changes after the preview, the apply stops with `plan-stale`. An agent that runs the same commands without a terminal gets `owner-confirmation-required` with nothing written; its job is to hand you the command in the error's hint. The operations log records the channel of your confirmation (`via: terminal`). See the [trust model](../guide/trust-model.md).

If you already applied without the flag, do not repeat `pitbox add` (the names now collide). Accept the skipped Skill with `pitbox activate <name> --accept-findings`, apply that plan, then install it with `pitbox sync <name> --target <agent>`.

## Activate or install a whole Source later

Imported a Source without `--install`? Activate every Inbox Skill of that Source, then install every Active one:

```bash
pitbox activate --source owner/skills
# replace PLAN_REF with the value printed above
pitbox activate --source owner/skills --yes --expect PLAN_REF
pitbox sync-all --source owner/skills --target claude-code
pitbox sync-all --source owner/skills --target claude-code --yes --expect PLAN_REF
```

For a local folder or archive, use the `source_id` from `pitbox status --json`. If a Skill joins or leaves the Source between preview and apply, the apply returns `plan-stale`. Large Sources install in batches of at most 100 Skills.

## Let an agent ask over MCP

An agent connected over MCP can request the install with `lifecycle_request` and action `install-source`. It is approved in **Agent requests** in the local UI or with `pitbox requests approve <id>`. The approval runs the same reviewed plan; accepting High findings there needs an interactive confirmation by default. See [MCP tools](../reference/mcp-tools.md).

Related: [Security scan](../guide/security-scan.md), [Sync Skills](sync-skills.md), [Review agent requests](review-agent-requests.md), [Troubleshooting](../reference/troubleshooting.md#source-install-skipped-a-skill-scan-high), [Commands](../reference/commands.md).
