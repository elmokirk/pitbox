---
title: Agent setup
description: Install and set up Pitbox for your user with read-only discovery, reviewed plans and explicit approval before writes.
navigation:
  group: How-To
  order: 1
---

# Agent setup: start here

Use this guide when a human asks you to install Pitbox or bring their installed
Skills under management. An agent is a coding tool such as Claude Code or Codex. Keep the existing installations working while the human tries Pitbox.
For development of Pitbox itself, read the repository's `AGENTS.md` instead.

1. **Check prerequisites without writing.** Run:

   ```bash
   node --version
   npm --version
   git --version
   ```

   Require Node **22.20 or newer**, npm and Git for this Git-versioned setup.
   If Pitbox is already on PATH, run `pitbox --version --json` and report its
   version. Keep an existing installation unless the user asks for an update.
   Stop if a prerequisite is missing or unsupported; explain what to install.
   Do not install system tools, change Git identity or elevate privileges silently.

2. **Ask these questions together before any write.** Show each proposed default
   and wait for the human's answers; defaults do not count as approval.

   - **Which coding agents do you use, and which should Pitbox manage?** Default:
     only the agents the human names. Never select every supported agent. This
     limits installation changes to the folders they intend to manage.
   - **Do you already have a workspace, or a team workspace repository to clone?
     Otherwise, where should the new workspace live?** Default for a new workspace:
     `~/pitbox`, because Pitbox discovers it automatically. Reuse an existing
     marked workspace; ask for the exact repository and destination before cloning.
     Do not confuse the Pitbox product checkout with a user's workspace.
   - **Bring existing installed Skills in: all, pick, or none?** Default for this
     trial: **pick one to three** so review stays small. The CLI's unattended
     adoption default is **none**. Adoption copies; it leaves installed copies
     intact. Choose **all** only after reviewing the complete batch and exclusions.
   - **Use strict scans: yes or no?** Default for this guide: **yes**, to require a current scan receipt before sync and apply extra intake checks.
     Activation and installation always block unaccepted High findings. The CLI's built-in
     `preferences.scan.strict` default is **false**. Use explicit `--strict` below;
     do not silently change saved settings. If the human chooses no, use
     `--no-strict` consistently where supported, and still stop on high findings
     for their decision. A scan does not prove safety or usefulness.
   - **CLI only, or also the local browser UI?** Default: **CLI only**, for the
     smallest trial. The UI is optional and starts a local process only when opened.
   - **Connect the Model Context Protocol (MCP) server or a native plugin, and for
     which agents?** Default: **no connection yet**. MCP lets an agent read the
     registry and submit requests; a plugin can add reminders and discovery tools.
     Choose one integration route per client to avoid duplicate servers.

3. **Install, then diagnose.** Before installation, show the human the npm package
   name, the global installation scope and this exact command. Run it only after
   approval:

   ```bash
   npm install --global @pitbox/cli
   ```

   Verify and diagnose without changing Skills:

   ```bash
   pitbox --version --json
   pitbox doctor --json
   ```

   Show `errors`, `warnings` and failed checks. Before first creation, `no-workspace`
   is expected: continue only to the creation
   preview below. A locally unavailable pinned installer can be reported before
   its first network fetch during sync. Stop on other failures and resolve them.

4. **Inventory before adoption.** In an existing workspace, change into its folder
   and run these read-only commands:

   ```bash
   pitbox adopt --json
   pitbox adopt --all --catalog --json
   ```

   Show installed names, source folders, differing copies, root/member name
   conflicts and discovery errors. The catalog has **not scanned content yet**.
   Stop on incomplete discovery. Do not pick a winning copy by modification time.

   Without a workspace these commands return `no-workspace`; do not create a hidden
   workspace to make them run. For **all**, the next init preview includes installed
   Skills it would copy into Inbox, and their findings. For **pick** or **none**, create an empty
   workspace first, then return to this inventory step. A full installation audit in JSON
   writes a local snapshot; use the scoped read-only audit in step 6 instead.

5. **Preview creation and adoption; ask before each write.** Skip creation for an
   existing workspace. Examples use the agreed default `~/pitbox`; substitute the
   exact approved path in both preview and confirmation.

   For **all**, preview creation together with adoption:

   ```bash
   pitbox init "~/pitbox" --adopt all --json
   ```

   Show the destination, created files, Git initialization, Skills to copy into Inbox,
   scan findings, skipped units, `remaining` and `data.plan_ref`. `init` accepts
   neither `--strict` nor `--no-strict`: inspect its findings and stop on high
   findings before confirming. After the user approves the plan in the conversation, substitute this preview's
   reference for `PLAN_REF`:

   ```bash
   pitbox init "~/pitbox" --adopt all --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
   ```

   For **pick** or **none**, preview creation without adoption:

   ```bash
   pitbox init "~/pitbox" --adopt none --json
   ```

   Show the path, created files and Git initialization, then wait for approval:

   ```bash
   pitbox init "~/pitbox" --adopt none --yes --json
   ```

   This creation-only preview has no `data.plan_ref`; do not invent one. Change
   into the created workspace. For **pick**, return to step 4 and replace
   `your-skill` with one reviewed installed name:

   ```bash
   pitbox adopt your-skill --strict --require-plan --json
   ```

   Show source, destination, every unit selected for adoption and its scan findings. After the user approves the plan in the conversation,
   approval, use the reference from that exact preview:

   ```bash
   pitbox adopt your-skill --strict --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
   ```

   For divergent copies or a deliberate subset, use the catalog's explicit source
   IDs and the [selected adoption flow](../reference/adoption-selection.md).
   For **all** in an existing workspace, preview
   `pitbox adopt --all --strict --require-plan --json`, then, only after the user approves the plan in the conversation,
   approval, repeat with `--expect PLAN_REF --yes`. Each batch copies at most
   500 Skills into Inbox. Review skipped and remaining units before another batch.

   Read the receipt after every write. Adoption copies the selected private Skills into Inbox and
   preserves installed copies. Init can create the workspace even if its subsequent
   adoption fails; inspect the outcome before retrying adoption, not init.

6. **Review, activate and sync only chosen targets.** Read the files in Inbox and
   findings with the human. Check structure:

   ```bash
   pitbox validate --json
   ```

   Validation is not a security review. For each approved Skill, preview:

   ```bash
   pitbox activate your-skill --json
   ```

   Show lifecycle changes and affected bundle members. After approval, apply with
   the activation preview's own reference:

   ```bash
   pitbox activate your-skill --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
   ```

   Activation makes the Skill installable; installation is a separate choice.
   Example for a human who chose **Claude Code only**:

   ```bash
   pitbox sync your-skill --target claude-code --strict --require-plan --json
   ```

   Show exact folders, visibility to other agents, installer invocation, scan
   findings, conflicts and any backup paths. The first sync fetches the pinned
   installer through npm/npx and needs network. After approval, use this sync
   preview's reference:

   ```bash
   pitbox sync your-skill --target claude-code --strict --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
   pitbox harness audit --skill your-skill --json
   ```

   Inspect the receipt, then require the intended target to report `in_sync`.
   Repeat the scoped audit for every installed Skill. For other choices, replace
   `claude-code` with only the approved [target IDs](../how-to/install-targets.md).
   `agents` is shared by Codex, Grok Build, OpenCode and Pi; `codex`
   aliases that shared target. Available own folders can narrow visibility.
   Do not imply a shared-folder install affects only one agent.

7. **Handle a new laptop or team clone separately.** Before cloning, show the
   exact human-supplied repository, destination and expected private source files;
   get approval. Clone the workspace, not the Pitbox product repository:

   ```bash
   git clone <your-workspace-remote> ~/pitbox
   cd ~/pitbox
   pitbox doctor --json
   pitbox status --json
   ```

   Confirm the `product: pitbox` marker in `registry/skills.yaml` and review local
   inventory as in step 4. Scan receipts and client settings do not travel with
   Git. Before the following receipt write, explain that scanning records local
   hashes without installing anything, and get approval:

   ```bash
   pitbox scan --all --strict --json
   pitbox sync-all --skills your-skill --target claude-code --strict --json
   ```

   Replace `your-skill` with a comma-separated list of approved active root Skills;
   do not include a bundle and its nested members separately. `--skills` binds this
   selected batch to its preview reference. Substitute only approved targets. Show
   the entire batch, findings, destinations and backups; wait for approval:

   ```bash
   pitbox sync-all --skills your-skill --target claude-code --strict --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
   ```

   Use the batch preview's reference and verify each Skill with the scoped audit
   in step 6. See [New machine setup](../how-to/new-machine.md) for local settings,
   private Packs and interrupted batch receipts. Do not sync every declared target
   merely because it was used on a teammate's machine.

8. **Add optional integrations only as agreed.** If the human chose the UI, explain
   that `pitbox ui` starts the bundled local browser app and stops with Ctrl+C;
   ask before starting it. This launch is not a JSON plan/apply command.
   See [Local UI](../how-to/use-the-local-ui.md).

   For manual MCP registration, this example is for an approved Codex connection:

   ```bash
   pitbox connect codex --json
   ```

   Show the config file or client command, entry text, workspace path and backup
   behavior. After approval, run:

   ```bash
   pitbox connect codex --yes --json
   ```

   `connect` has no `--expect` support; it evaluates a fresh plan. Stop if the
   observed config or intended scope has changed. Choose `claude-code`, `codex`
   or `opencode` only as requested, restart that client and verify its MCP status.
   For a native plugin, follow [Install plugins](../how-to/install-plugins.md)
   and show its exact install command and effects before approval. Use
   [Connect agents](../how-to/connect-agents.md) for other clients and verification;
   do not duplicate a plugin's MCP entry with manual registration.

9. **Stop and report instead of guessing.** Never pass `--yes` or `--expect` until
   the human has seen and approved that operation's plan. Keep source, selection,
   scan policy, workspace and target arguments identical. Replace each `PLAN_REF`
   with `data.plan_ref` from the immediately preceding matching preview; never
   reuse a reference from another operation.

   - **High scan findings:** show the Skill, rule, file and line from the brief `warn` (or the same preview with `--json`). Never paste Skill text into the conversation.
     Stop; ask whether to repair or exclude the Skill. Never disable strictness or
     add a findings override to make setup pass.
   - **Conflicts, incomplete discovery or failed checks:** show affected names,
     paths and the error's safe next step. Stop that operation without overwriting
     or choosing a divergent source on the human's behalf.
   - **Changed plan, stale reference or missing/stale scan receipt:** show what
     changed. Re-preview; request approval again. A rescan writes receipt hashes,
     so explain that write before running it. Do not auto-retry a confirmed write
     after a timeout: inspect current state and receipts first.
   - **Windows quoting guard:** if output says **Apply command unavailable on
     Windows**, show the raw diagnostic and affected argument. Do not strip quotes,
     change the path or drop the plan reference. Keep the JSON preview; use separate
     arguments with `shell: false` as described in [Commands](../reference/commands.md),
     or stop for manual handling. Never execute a joined generated shell string.

10. **Hand back verification and recovery.** Report the workspace, adopted and
    deferred Skills, approved target folders, scan findings, audit results and any
    remaining work. Keep JSON receipts private; they can contain local paths.
    Before sync, cancelling this trial leaves the original installed copies intact.
    After refresh or replacement, inspect receipt `backup_dir` values before
    deliberately restoring wanted files; see [Backups and recovery](../how-to/install-targets.md#backups-before-overwriting-copies).
    Git restores committed workspace source, not agent installations or client
    configuration. Do not deactivate everything to undo adoption: that removes
    installed copies. Follow [Uninstall](../how-to/uninstall.md) only for an agreed
    removal, preserving originals and reviewing config backups. See the
    [JSON contract](../reference/json-contract.md) for receipts and failure handling.

## Skill links after setup

For "install this skill", a GitHub/skills.sh link or a pasted `npx skills add` command, preview `pitbox add <source>` through the CLI, which also works without MCP. Show the plan; ask which agents before using `--install <targets>` and obtain confirmation before `--yes --expect PLAN_REF`. For a whole Source (such as `owner/repo`), run `pitbox add <owner>/<repo> --install <agent> --brief`. Every Skill lands in the Inbox on its own, with the same Source. If High findings appear, show them once (rule, file and line, never excerpts) and hand the owner the command Pitbox printed; the owner runs it in a terminal and confirms there. Never add `--accept-findings` yourself and never change the approval setting; see the [trust model](../guide/trust-model.md). To remove a Skill or Source, preview `pitbox remove <name>` or `pitbox remove --source <owner/repo>`; never delete Skill folders by hand. If `pitbox` is not on PATH, tell the user and ask before falling back. The [native plugin reminder](../how-to/install-plugins.md#route-skill-installation-requests-through-pitbox) is advisory, with no interception hook. For a remote agent, follow the [SSH connection guide](../how-to/connect-remote-agents.md).

To install a Skill in one project only, use `pitbox project install <name> --target claude-code` (or `--target agents`); without `--target`, a project without an agent folder is refused with `targets-required`; see [Project Skills](../how-to/project-skills.md).
