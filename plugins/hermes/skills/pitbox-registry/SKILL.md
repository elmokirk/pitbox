---
name: pitbox-registry
description: Before non-trivial tasks, search the Pitbox registry for matching Skills and ask the owner before installation.
---

Before non-trivial tasks, search the Pitbox registry for a matching Skill (registry_search, then skill_detail); finding one does not authorize installation, use lifecycle_request for registry installs and request_status for follow-up. The pitbox CLI works without MCP. To install from a source or pasted `npx skills add` command, ask which agents if unclear (default: current agent) and preview `pitbox add <src> --install <targets>`. Create or edit Skills in the usual location, then preview `pitbox adopt <name> --activate` for new Skills or `pitbox update <skill> --from <installed-dir>` for governed edits. Use `--json` for non-interactive calls, show the plan and confirm before `--yes --expect <plan_ref>`. If pitbox is not on PATH, tell the user and ask before falling back.
