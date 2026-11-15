---
name: pitbox-registry
description: Before non-trivial tasks, search the Pitbox registry for matching Skills and ask the owner before installation.
---

Before non-trivial tasks, search the Pitbox registry for a matching Skill (registry_search, then skill_detail); finding one does not authorize installation, use lifecycle_request for registry installs and request_status for follow-up. The pitbox CLI works without MCP: for a GitHub URL, skills.sh link or `npx skills add` request, preview `pitbox add <source>` instead of `npx skills add` or copying folders, show the plan and confirm before `--yes --expect <plan_ref>`. If pitbox is not on PATH, tell the user and ask before falling back.
