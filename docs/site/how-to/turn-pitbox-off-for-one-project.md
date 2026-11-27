---
title: Turn Pitbox off for one project
description: Opt out of Pitbox tools or reminders in a project using a trusted registration.
navigation:
  group: How-To
  order: 125
---

# Turn Pitbox off for one project

Run this from the project directory to preview a shared project setting:

```bash
pitbox settings set preferences.integration.enabled false --scope project --project-dir . --json
```

Review the plan. Replace `PLAN_REF` below with its `data.plan_ref` and apply it from the same directory.

```bash
# replace PLAN_REF with the value printed above
pitbox settings set preferences.integration.enabled false --scope project --project-dir . --yes --expect PLAN_REF --json
pitbox settings show --effective --project-dir .
```

Use `--scope local` for a personal choice. Use `preferences.integration.session_reminder` to silence the reminder and keep the tools available.

Set `PITBOX_PROJECT` to the project directory in the MCP registration you trust, then restart the agent session. Disable duplicate global registrations in your agent's native settings. Verify that a tool call returns `PITBOX_DISABLED_IN_PROJECT` in this session and still works from a separate enabled project. From the intended project, run `pitbox doctor` to check the CLI binding and settings sources.

## What this does and does not do

This switch controls Pitbox only. In the switched-off project, every Pitbox tool refuses with `PITBOX_DISABLED_IN_PROJECT`, nothing is read or written, and reminders stay silent. Your agent may still list the Pitbox tools there. Pitbox does not yet verify host-side opt-out. To hide the tools or the Skills your agent loads from disk, use that agent's own MCP and Skill settings.

- [Settings reference](../reference/settings.md)
- [Connect your agents](connect-agents.md)
- [Install native agent plugins](install-plugins.md)
