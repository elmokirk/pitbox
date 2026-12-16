---
title: Quickstart
description: Add one Skill to one agent, compare the installed copy, undo the change, then add more Skills step by step or a whole Source.
navigation:
  group: Getting Started
  order: 40
---

# Quickstart

Start with [Installation](./installation.md) and a workspace from `pitbox init`. The imports and the first sync below need network access; see [Installation](installation.md) for the pinned installer and offline limits.

If you already have Skills installed in your agents, start with [adoption](./create-a-workspace.md#bring-installed-skills-into-the-workspace) instead. For a Skill you just created in your agent, preview `pitbox adopt <name> --activate`; see [Keep your Skill habits](../guide/keep-your-skill-habits.md).

## 1. Add one Skill to one agent

Use a source you trust. Preview first:

```bash
pitbox add anthropics/skills/frontend-design --install claude-code
```

The preview shows the scan result, the Inbox folder, the activation and the Claude Code folder it will write. Nothing is written yet. Its last line starts with `Next:` and holds the apply command with the plan reference. Apply exactly that plan:

```bash
pitbox add anthropics/skills/frontend-design --install claude-code --yes --expect <plan_ref>
```

Replace `<plan_ref>` with the 64-character value from the preview. If the source, the registry or the destination changed since the preview, Pitbox refuses with `plan-stale`; preview again. The success line names the workspace and the agent folder it wrote. With Git, the workspace gets one commit for this change.

`owner/repo/skill` selects one Skill of a repository. Other sources work too: a GitHub tree URL, a skills.sh URL, a folder, a ZIP or a `.skill` file. `--install agents` writes the shared folder that Codex, Grok Build, OpenCode and Pi read; see [Install targets](../how-to/install-targets.md).

## 2. Compare, and keep a local edit

Scan findings appear in the preview. After reviewing a hand edit, `pitbox scan <skill>` clears its changed-content warning; it does not approve the edit for you.

Edit the installed copy, `~/.claude/skills/frontend-design/SKILL.md`, as you would while working with your agent. Then:

```bash
pitbox harness audit --skill frontend-design
pitbox diff frontend-design --target claude-code
pitbox update frontend-design --from claude-code
```

1. The audit counts the folders that hold the Skill and estimates the description characters each agent folder loads in every session. Before your edit it shows **In sync**; after it, **Diverged from workspace**. See [Installation states](../guide/installation-states.md).
2. `diff` shows the changed lines and writes nothing.
3. `update --from claude-code` previews taking the Claude Code copy into the workspace as a new version. Without `--from`, `update` finds an edited copy by itself when only one agent folder holds one. Its last line starts with `Next:` and holds the apply command with `--yes --expect` and the plan reference; run that line. Without an edit, `update` reports no changes.

The apply saves the replaced workspace folder and the old agent copy first, and ends with one `pitbox restore "<backup>" --replace` line per folder. The line for `skills/active/...` brings the original version back into the workspace; `restore` previews, and its own `Next:` line applies. Your edit stays in the agent folder, so both versions remain. See [Restore a backup](../how-to/restore-a-backup.md).

If two agents hold different edits, `pitbox update frontend-design` refuses and lists both copies with their folders; `pitbox harness audit --skill frontend-design` shows which agent folders differ. Pick the one to keep with `--from <target id>` (`claude-code` or `agents`). The other agent's copy is then replaced by the kept version after a backup, and its `pitbox restore` line is printed.

The workspace update keeps the uncommitted-change guard: if the Skill folder in the workspace has changes Git has not committed, `update` stops and names the files; commit them, or pass `--force`.

## 3. Undo

`remove` deletes only copies that match the workspace. If the agent copy differs, for example after you restored the original in step 2 or edited the copy without keeping the edit, `remove` refuses with `unmanaged-copy`, because Pitbox cannot prove the copy is its own. Make them match first: `pitbox update frontend-design --from claude-code` takes the edit into the workspace, or `pitbox sync frontend-design --target claude-code --replace-divergent` puts the workspace version into the agent folder after saving the edit. Both preview first and print their apply line. Then:

```bash
pitbox remove frontend-design
pitbox remove frontend-design --yes --expect <plan_ref>
```

Replace `<plan_ref>` with the 64-character value from the preview's `Next:` line. `remove` saves the workspace folder and the Claude Code copy before it deletes them. The output prints one `pitbox restore` command per folder; run one, then the `Next:` line it prints, to put that folder back byte for byte.

## 4. Review each stage separately

To read a Skill in the Inbox before you activate it, run the stages one by one. This example selects one folder of a repository and renames it:

```bash
pitbox ingest-from "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable
pitbox ingest-from "https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable" --rename pbakaus-impeccable --yes --expect <plan_ref>
pitbox validate
```

Pitbox scans the Skill and copies it into `skills/inbox/`, recording its source URL and commit. Read the Skill in the Inbox and its scan findings. Validation checks structure; it does not prove the Skill is safe or useful.

```bash
pitbox activate pbakaus-impeccable
pitbox activate pbakaus-impeccable --yes --expect <plan_ref>
pitbox sync pbakaus-impeccable --target claude-code
pitbox sync pbakaus-impeccable --target claude-code --yes --expect <plan_ref>
pitbox status
```

Activation makes the Skill installable; `sync` installs it. In a terminal, each preview can also ask for confirmation directly. If a Skill has High scan findings, activation and sync refuse it. Accepting them needs an interactive confirmation in a terminal or the local UI; an agent without one gets `owner-confirmation-required` and hands you the command. The check sees a terminal, not a person; see the [trust model](../guide/trust-model.md).

The boxed SKILLS banner during sync comes from the pinned upstream installer, not from Pitbox.

## 5. Add a whole Source

A repository with many Skills is one Source. Pitbox stages every Skill on its own, all with the same Source. This previews the whole public repository `anthropics/skills`:

```bash
pitbox add anthropics/skills --install claude-code --brief
```

Checked on 2026-12-15 in a fresh workspace, the preview lists 19 Skills: 18 would install, and `claude-api` stays in the Inbox because of three High findings, with each finding's rule, file and line in `warn`. The brief line's `plan_ref` and `next` say how to go on. A Skill with High findings is skipped; accepting its findings needs an interactive confirmation in a terminal. See [Install a whole Source](../how-to/install-a-whole-source.md).

## Next steps

- [Core concepts](../guide/core-concepts.md) for the registry and lifecycle model.
- [Workspace history](../guide/workspace-history.md) for the commit after each write.
- [Sync Skills](../how-to/sync-skills.md) for other targets and batches.
- [Project Skills](../how-to/project-skills.md) to install a Skill in one project only.
- [Connect agents](../how-to/connect-agents.md) for MCP access.
