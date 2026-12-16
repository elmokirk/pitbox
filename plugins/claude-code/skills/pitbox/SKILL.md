---
name: pitbox
description: Install, remove, update, find, adopt or create Agent Skills, or keep an edited copy, for Claude Code, Codex, Grok Build, OpenCode and Pi with Pitbox, also when Pitbox is not named ("installiere", "deaktiviere", "lösche den Skill", "welche Skills sind installiert"). Never copy Skill folders by hand.
metadata:
  author: pitbox
  version: 0.2.0
  pitbox_schema_version: "1"
  pitbox_created_at: "2026-09-11"
  pitbox_updated_at: "2026-12-14"
---

# Pitbox

Rules that `pitbox --help` does not teach:

1. Preview, then apply. Run the command without `--yes`, then apply with `--yes --expect <plan_ref>` from that preview. One exception: `pitbox add <source> --install <agent> --yes` applies in one step when the plan is clean; otherwise it returns the preview and the reason.
2. Never copy, move or delete Skill folders by hand. Pitbox backs up what it replaces and prints the restore command.
3. High findings belong to the owner. On `owner-confirmation-required`, show the findings and hand the owner the command from `hint`. Never accept them yourself.
4. Ask for the target agent when the user named none and it is not the agent you run in.
5. Add `--brief` for one JSON line and follow its `next`. `pitbox <command> --help` lists options.
6. Without a shell you are in request mode: use the MCP tools and `lifecycle_request`. Who approves what: Pitbox docs, `guide/trust-model.md`.

| Task | Read |
|---|---|
| What waits for review: Inbox Skills, agent requests | `pitbox inbox` (`--brief`: counts) |
| Install a Skill or a whole Source | `references/install.md` |
| Create a Skill or register one that exists | `references/create-and-adopt.md` |
| Drift, keep an edited copy (`update --from <agent>`), updates | `references/drift-and-update.md` |
| Turn off, remove, undo a removal | `references/remove.md` |
| Skills for one project only | `references/project.md` |
| Scan findings | `references/findings.md` |
| Packs | `references/packs.md` |
