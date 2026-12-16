# Changelog

All notable changes to Pitbox are documented here. Versions follow [Semantic Versioning](https://semver.org/).

## 0.1.1

**Released 2026-12-16.** A trust patch that closes gaps between what Pitbox printed and what it did. Nothing is lost when Pitbox deletes or replaces a Skill, accepting High scan findings needs an interactive confirmation by default, and agents can read reviewed Skills without installing them. **The upgrade is one way**: Pitbox 0.1.0 cannot read a workspace that 0.1.1 has written. Read [Upgrade](docs/site/how-to/upgrade.md) before the first write.

### Upgrade notes

- One-way manifests. 0.1.1 reads the old field `library` and writes `bundle` on the first write to each manifest. After that, Pitbox 0.1.0 reports a missing library and cannot use the workspace. Run every Pitbox launcher (CLI, plugins, MCP entries) at 0.1.1 before the first write. `pitbox doctor` counts the manifests that still carry the old key (check `manifest-keys`) and says when the registry was written by 0.1.0; `pitbox registry check` fails once on a 0.1.0 workspace until `pitbox registry build --yes` or the first write.
- Existing workspaces keep history off: `preferences.history.auto_commit` is `true` only for workspaces created by 0.1.1, and `doctor` names the setting.
- A UI column layout saved by 0.1.0 loses the Bundle column once; turn it back on in the column menu. A `?group=library` bookmark opens ungrouped.
- OpenCode plugin: OpenCode 2.x does not load the wrapper that `pitbox connect opencode --plugin` wrote in 0.1.0 (its log says the plugin must export a default definition, and `pitbox_search`, `pitbox_skill_detail` and the session list are missing). Preview with `pitbox connect opencode --plugin --json`, apply with `pitbox connect opencode --plugin --yes`, restart OpenCode; the old wrapper is backed up. `pitbox doctor` names it as `opencode-plugin-wrapper`. On OpenCode 1.x the 0.1.0 wrapper keeps loading. See [Upgrade](docs/site/how-to/upgrade.md#refresh-native-plugins).
- Operator Skill: a 0.1.0 workspace keeps the 0.1.0 operator Skill `pitbox`, which teaches removed options. `pitbox doctor` reports it as `operator-skill` (older, locally changed, or newer than the package) and prints one `pitbox update pitbox --from "<package folder>/examples/skills/pitbox"` command that previews the update.
- Settings: `preferences.ingest.library_ask_on_rootless` is removed; `preferences.ingest.prefix_with_library_name` is renamed to `preferences.ingest.prefix_with_bundle_name` without a mapping. A stored old key is ignored.

### JSON and output contract changes

- **Restore steps.** Every command that deletes or replaces Skill bytes saves them first and returns `data.restore[]` (for a batch `data.items[].restore[]`) with `{origin, backup | commit, command}`. `command` is `pitbox restore <backup>` or `git -C <workspace> ...`; the text output prints the same command. `remove` adds `data.history[]` when a Git commit holds the folder byte for byte. Brief output carries `restore` (the first three commands) and `restore_count`.
- **New command `pitbox restore <backup>`** puts a printed backup back at its original path (preview, then `--yes --expect`). It refuses when the path holds other content and names `--replace`, which saves the current content first. A backup that fails its integrity check is refused.
- **Drift direction.** Equal versions with changed content report `drift.kind: content` and `drift.direction: diverged` (label `Diverged from workspace`); `behind` and `ahead` now mean version differences only. A version difference with differing bytes also carries `drift.content_changed: true`. `diff --json` adds the same `drift` observation. Summary counts follow the same rule. The `update` warning type `direction-unknown` is renamed `content-diverged` (installed copy and workspace differ, neither shown to be newer); `workspace-newer` stays.
- **Audit folders.** `harness audit` counts folders, not agents: each Skill carries `folders {installed, total}` (printed folders with a usable copy for a declared agent, plus folders in state `missing`) next to `coverage` per storage group, and the agents that read each folder in `targets[<id>].visible_to`. Text shows `In 1 of 2 folders` while a declared agent has no copy, otherwise `2/2 folders`; a `missing` cell reads `Not installed yet`, and `INSTALLATION STATES` counts each state on its own. `storage_groups[]` gains a row per agent's own folder and `storage_groups[].load_estimate {skills, description_chars}`, an estimate of the description characters each folder loads in every session (Unicode code points). `harnesses.storage_group_counts` covers the default zone only. In the HTML report, `counts.stale` counts installed Inbox Skills.
- **Locks.** A second writer gets `workspace-busy` while another write runs; `lock-recovery-busy` now appears only for a stale or unreadable lock. Locks carry a `namespace` field.
- **Project status.** `project status` items keep `state` (content) and add `workspace_state` (`active`, `off`, `retired`, `removed`); `workspace_lifecycle` is removed.
- **Confirmation channel.** Every operations log entry carries `via` (`terminal`, `ui`, `non-interactive`, `request-approval`); a run that inherits a parent's confirmation adds `inherited: true`, and request approvals add `request_id`. `provenance_meta.reviewed.via` is written only when High findings were accepted for those bytes. `ops clear` leaves one entry with `cleared`.
- **High findings.** New error `owner-confirmation-required`: without an interactive confirmation, `--accept-findings` (`add`, `ingest-from`, `adopt`, `activate`, `requests approve`), `--allow-findings` (`update`, `edit`, `requests approve`, `pack export`, `pack publish`) and `settings set preferences.approval.high_findings agent` write nothing. The error's `hint` carries the command to run in a terminal, except for the settings change, whose hint names no command on purpose.
- **Requests.** `requests approve` applies activate, deactivate, sync, unsync and remove requests in one step. The request then reads `status: approved`, `completed: true`, `result: applied`; a partial install-source approval reads `result: partial` with `partial`. Proposal approval returns `data.applied`. A second approve changes nothing. MCP `request_status` reports `result` and no longer says that approval does not install. `requests list --json` carries `result` and, after a failed approval, `partial` on each request row.
- **One-command add.** `add <source> --install <target> --yes` applies in one command for exactly one clean Skill (no High or Medium finding, no name conflict, no `--require-plan`); otherwise it writes nothing and fails with `one-step-refused` and the reason in `data.reason`, or with the code of the refusal itself (for example `all-collided` for a name conflict).
- **History.** With `auto_commit`, Pitbox records only the run?s writes on previously clean paths. A write touching uncommitted changes or index flags can apply without a commit and reports the affected paths. Pitbox checks candidate trees with a scratch index and object store. Recovery prints exact current-run files only when Git has an identity, HEAD is attached, there is no Git operation, staged change or marked index entry in scope, and the candidate passes validation and size limits. Other Skill folders and stale-index repairs get read-only status guidance. Brief output points to the operation receipt.
- **MCP.** `skill_detail` takes `full: true` (whole `SKILL.md` plus `files`, the installable file list) and `file: <relative path>`. A Skill that is not servable (Inbox, Off, Retired, an undecided High finding, a stale scan) is returned as `{name, state, servable: false}` in search and detail, and its text never leaves Pitbox. `registry_search` no longer echoes `query`. `registry_status` builds `tag_vocabulary` from the servable rows of the returned page, not from the whole registry. New reply codes: `file-not-served`, `file-unavailable`, `file-too-large`, `file-unsupported`, `skill-too-large`. The server `instructions` are shorter and hold no `--yes` recipe.
- **Brief output.** The envelope can carry `note` (review advice); `next` is only a runnable command line, or a reason with the safe next step. Scan results can carry `suppressed_hint`, naming the lowest hidden level (`--severity low` or `--severity medium`).
- **Keep an edited copy.** `pitbox update <name> --from <target id>` (for example `claude-code` or `agents`) takes that agent's installed copy into the workspace; the folder form still works. With two different edits, `update` without `--from` refuses and prints one command per copy. `diff` prints the same command as its keep-installed hint, and `diff --brief` carries it in `next`. A kept edit is no longer undone by the next `update` or `update --all`: both compare against the recorded upstream and the bytes last taken (`provenance_meta.taken_digest`), report the workspace edit as `local-changes`, and leave it out of a batch (`replaces-local-changes` when the upstream changed). An agent copy counts as an edit only when its bytes match no state Pitbox wrote or holds; an older or untouched copy is named as `older-copy` and never offered to keep; `update --all` leaves a Skill out instead of replacing an edited copy (`edited-copy`). **Behaviour change:** `update <name>` no longer takes an installed copy without `--from`.
- **MCP protocol.** The server implements revision 2026-07-28 for its methods (`server/discover`, per-request `_meta` with protocol version and client capabilities, `resultType` and server info on every result, `-32022` with `supported` and `requested`) and keeps the `initialize` handshake of 2025-11-25, 2025-06-18, 2025-03-26 and 2024-11-05. `server/discover` answers with private cache scope and a 60-second lifetime; `tools/list` keeps the eight tools. A legacy request without an id is a notification and gets no reply; a message without a method gets `-32600`, and without an id `id: null` (JSON-RPC 2.0, as for parse errors; the 2025-11-25 schema would prefer no id). `pitbox_skill_detail` in the plugins treats an empty `file` as no file.
- **Inbox.** New read-only command `pitbox inbox`: staged Skills grouped by Source with High and Medium counts and pending agent requests, each row with its next command. JSON `data.sources[] {source, skills[], high, medium}` and `data.requests[] {id}`; `--brief` returns counts.
- **Bundle field.** The field `bundle` replaces `library` in manifests, `registry/skills.yaml`, `install-status.json`, `search`, `registry report` and `skill-files` JSON and MCP `registry_search`; artifact types are `bundle` and `bundle-root`. `harness audit` prints `BUNDLE CHECKS`. Bundle values are checked as names only.
- **Activation receipt.** `activate` replaces `data.next` with `data.note` (the Skill is findable by connected agents; activation installed nothing). A single activated Skill carries one `suggestions[]` entry of type `sync-preview` per compatible folder, with `target` and `payload.command`; several Skills get the note only. A `sync <name>` without `--target` outside a terminal fails with the same `sync-preview` suggestions.
- **Withheld findings.** Scan finding objects carry a fixed `note` instead of the matched text for a prompt-injection finding and for any finding on a line inside a hidden comment; withheld Inbox findings carry `file`, `line` and `note`. Default `search` returns a match withheld by the scan gate as `{name, state}`; `--all` keeps descriptions.
- **Write warnings.** `workspace-not-default` (the current folder chose a workspace other than the recorded default; text names the workspace first) and `workspace-upgraded` (this write converted a 0.1.0 registry, once; `requests approve` relays it from the applied change).
- **Brief output, closing fixes.** `activate` carries `note` and the first folder preview as `next`; a finding whose text is withheld keeps one line with rule, file and line in `warn`, also on blocked, error and Inbox returns, and `workspace-not-default` stays as a code there. An update check with nothing ready, and `pack export --check` (now `plan_ref: null`), offer no apply command.
- **MCP requests.** `lifecycle_request` with `action: "activate"` for a Skill that is already active is not queued: the reply is `{queued: false, note}` saying that installing for an agent is `sync` with targets. An unknown argument is refused with `invalid-arguments`, and the message names the allowed arguments.
- **New error codes:** `required-by`, `backup-failed`, `backup-invalid`, `delete-blocked`, `restore-conflict`, `restore-unverified`, `owner-confirmation-required`, `one-step-refused`, `foreign-installer-entry`, `copy-unverified`, `delete-unverified`, and for `update`: `divergent-copies`, `edited-copy`, `local-changes`, `no-update-source`, `replaces-local-changes`. New status warnings: `unreported-delete`, `unfinished-restore`.

### Added

- New workspaces are a Git repository with a first commit and `.gitattributes` `* -text`, so Git keeps every byte. Without a Git identity Pitbox commits with a local fallback identity and says so; without Git, `init` and `doctor` say "no history, backups only". Pitbox never adds a remote and never pushes; inside a larger repository it commits nothing. See [Workspace history](docs/site/guide/workspace-history.md).
- Settings `preferences.history.auto_commit` (workspace) and `preferences.approval.high_findings` (`interactive` by default; `agent` restores the 0.1.0 behaviour and needs an interactive confirmation in a terminal to set; a project may only restrict it).
- `remove --keep-installed` removes only the workspace Skill. `remove` warns that Pitbox does not track project copies and that a copy installed into a project is removed there. `project remove <name> --force` deletes a project copy whose workspace Skill is gone, after a backup.
- `pitbox init` without a path uses `PITBOX_ROOT`, and on a machine with a default workspace it says that it re-points the default.
- `pitbox --help` lists the stable commands; `pitbox help all` lists every command. `restore`, `connect`, `diff`, `harness` and `update` joined the stable tier.
- The session Skill list shows up to eight active Skills that pass the scan gate and are absent from the agent's global Skill folders, one line each with up to 80 description characters, at most 1,000 characters, then `(+K more: <search tool>)`. It comes through the MCP instructions in hosts that pass them to the model (Claude Code, OpenCode 2.x) or through a plugin reminder (Codex, OpenCode 1.x, Pi); the built-in `pitbox` Skill is never listed, and `preferences.integration.session_reminder` switches it off. Limit: beyond the listed Skills an agent finds a Skill only when it is asked to search. Observed on OpenCode 2.5.0 on 2026-12-15: GLM 5.3 Flash used the listed matching Skill in 18 of 18 attempts and GPT-6 Luna in 10 of 18 (two models, one host).
- `pitbox doctor` names an OpenCode plugin wrapper written by 0.1.0 (`opencode-plugin-wrapper`) and an operator Skill that differs from the shipped one (`operator-skill`), each with the command that replaces it.
- `pitbox doctor` checks for ignored Skill files and validates the last commit with a scratch checkout and index. When the last commit lacks the Skill files found on disk, Doctor prints a scoped status command.

### Changed

- A legacy kept edit stays in the workspace when its recorded upstream revision matches the current upstream head.
- Brief previews of replacement plans lead to a read-only comparison or detailed preview. The warning names the owner?s apply step. Batch update summaries count only eligible updates and completed changes.
- Pack restores directly under the home folder require an existing Pack export at the destination.
- The session Skill list shows up to eight entries in alphabetical order with up to 80 description characters. Ask the agent to search for other Skills. The MCP instructions link to the trust model.
- Doctor prints a history-setting preview with an apply step. Enabling history in an uncommitted workspace calls out the initial Git commit.
- Sync refusals for unapproved High findings name the owner?s review and acceptance step.
- The npm package includes the security policy, changelog and repository metadata.

- Installs through the pinned `skills` installer read from a verified snapshot at `registry/_install-src/<name>` (git-ignored) and call the installer once per Skill, so each lock entry points to that Skill's own reviewed source. Uninstall goes through the installer's own remove after the backup, so the installer drops its entry. Sync JSON lists the calls in `invocations`. Measured on Windows 11 with Node 24.11.1 and a warm npm cache on a loaded machine, `sync-all --target agents` for 1, 10 and 40 Skills took 5.3, 14.5 and 39.5 seconds with `skills@1.11.0` (median of three; the same code with `skills@1.7.4`: 5.3, 12.2 and 37.4; 0.1.0: 3.4, 5.2 and 12.5 seconds).
- Pitbox pins `skills@1.11.0` (published 2026-12-14), which uses `tar` 8, in place of `skills@1.7.4` (`tar` 7); the root `tar` override is gone. Pitbox passes `--no-config` on every external installer call, so installer configuration files cannot change the reviewed plan. Adoption verifies lock entries written by 1.7.4 and by 1.11.0. Observed on 2026-12-15 with a local source: the installer made no network request. The installer's location is read as UTF-8 JSON from the running Node, so a TEMP or npm cache path with non-ASCII characters, `&` or `^` works on Windows; `doctor` checks the installer through the same resolution, from the npm cache only.
- The OpenCode plugin loads on OpenCode 2.x (default export) and on 1.x (the `PitboxPlugin` export). `connect opencode --plugin` writes a wrapper that re-exports the default and backs up and replaces the exact 0.1.0 wrapper. Tested on Windows on 2026-12-15: OpenCode 2.5.0 with the MCP server and the plugin, OpenCode 1.19.3 with the plugin, also through a 0.1.0 wrapper. `connect` keeps the indentation and line endings of an existing JSON config.
- Native and project installs no longer copy management files: `skill.yaml`, `metadata.json`, `.gitkeep`, `.git`, `node_modules`, `__pycache__`, `__pypackages__` and `*.pyc` at any depth are neither copied nor hashed. A 0.1.0 install that still holds `skill.yaml` audits as in sync. Global copies hold no absolute local path.
- Adopting a copy that another installer manages records a fingerprint of its verified entry (`adopted_installer`); `sync` then refreshes the copy and keeps that entry. Unsync of such a copy can leave its foreign lock entry; manage it with the original installer.
- Workspace history: the check before an automatic commit judges only what the commit changes. Each Skill with a changed file or a changed registry row must be consistent in itself, and the commit may add no duplicate name, missing required dependency or cycle. Errors that the last commit already has elsewhere (also in `registry/harnesses.yaml`) never block a commit, so the history never stops for good. A registry row is recorded only together with the files of its Skill. `pitbox validate` judges the files on disk; `pitbox doctor` also checks the last commit.
- Workspace history: new workspaces ignore `.env`, `.env.*` and `*.log` only at the top of the workspace, and operating-system files (`.DS_Store`, `Thumbs.db`, `desktop.ini`) only outside Skill folders. Every file Pitbox installs from a Skill is recorded, also when a `.gitignore` names it (added with `git add -f`; Pitbox never edits your `.gitignore`). A file you put into a Skill folder and keep out of Git is never recorded on its own: a command that moves, replaces or deletes that folder applies, makes no commit and names the file with the step that records it.
- Workspace history: a case-only rename or a file changed outside the run keeps the whole Skill folder out of the commit; a damaged `.git/pitbox` folder never refuses a commit; an interrupted commit is repaired by the next write from Pitbox's own record, entry by entry, and entries you staged afterwards stay; a commit on a detached HEAD says that it is on no branch; a failed `init` keeps files that appeared meanwhile and names them.
- A `.env` or `.env.<x>` file in a Skill (not `.env.example`, `.env.sample` or `.env.template`) is installed and recorded like every other Skill file. Writes that record history name it in a `skill-env-file` warning; `sync`, `sync-all` and `project install` name it in preview and apply. Whether such files leave the installed set is an open decision.
- `remove` refuses a Skill that another Skill outside the removal requires (`required-by`, in the preview and the apply). The message names the Skills that require it; the hint and brief `next` print one preview that removes them together, or remove them first, or edit their `skill.yaml`. An optional dependency does not block. In 0.1.0 the removal applied and left the workspace invalid, so Pitbox refused further writes until it was repaired.
- Output redaction no longer masks the reason after a folder named `secret`, `token` or `password` (for example `skills/inbox/meta/secret: ...`).
- `update` applies without `--force` when the workspace has no commits or the Skill is untracked; the dirty refusal fires only for a tracked, modified Skill whose upstream changed.
- Deletes and copies go through one verified module. On Windows with Node 24.11.1, `fs.rmSync` silently did nothing and `fs.cpSync` crashed or wrote to a wrongly encoded folder when a path held a character such as `Ä`; a user folder named `Jörg` broke `init`. A copy now recreates links as links and never follows them (on Windows a folder link becomes a junction). See [Paths with non-ASCII characters](docs/site/how-to/non-ascii-paths.md).
- The operator Skill is a short router with reference files per task, and MCP texts stay within tested size budgets.
- The how-to for installing a whole Source is `install-a-whole-source.md`.
- Restore boundary: one rule decides where Pitbox keeps a project copy or a Pack export and where `pitbox restore` writes. Restore writes only to workspace Skill folders, configured agent Skill folders, project Skill folders and Pack export folders. For project and Pack copies it refuses network paths, the workspace, the package, agent folders and the home's `AppData` and `Library` folders, and for Packs also the home folder and hidden folders in it. A Pack restore with `--replace` needs a `skillpack.yaml` in the destination. Project installs and Pack exports to those places are refused in the preview. `project status` refuses the home folder, the workspace, the package and agent folders as a project, and lists legacy copies under `AppData` or `Library` with a manual step.
- `requests approve` checks the High findings rule before it offers an apply step; a request approved after the Skill was activated separately records `already-active` without running the activation again, and the approval relays the applied change's warnings, suggestions and commit.
- Agent-facing texts (MCP, plugins, operator Skill, help) say "active" instead of "reviewed". No printed `next` line proposes a batch over all active Skills or applies without a preview; printed commands either run as shown or read as usage.
- Docs: "Reviewed" is defined as scanned and activated with your rights, possibly by an agent; reading a Skill over MCP without installing works for Skills made of instructions, and a Skill with scripts needs an install.
- Docs: SECURITY.md names the forged backup record limit of `pitbox restore`, the installer audit of 2026-12-15 and the residual risk that the installer's dependencies float.
- UI: the local app shows an Alpha badge; the High findings confirmation and the import page say that the record names the channel, not the person. The help topic on agent requests says that approving applies the change and that an agent with a shell runs Pitbox with your rights.
- CLI: `pitbox --help` opens with the product description in place of "global skill sync" (text only; JSON `data.scope` unchanged).

### Removed

- The legacy commands `library list` and `library install`, every `--library` option (`activate`, `search`, `trigger-audit`, `harness sync`, `provenance set`), `registry build --with-libraries`, the error codes `library-conflicts` and `library-install-failed`, and `registry/libraries.yaml` from the package.
- `REGISTRY_REMINDER` in the plugin tools; the reminder text comes from one source.

### Known limits

- The interactive confirmation sees a terminal, not a person. A process with your rights can imitate a terminal, edit the settings file or copy files directly. See the [trust model](docs/site/guide/trust-model.md).
- The repair command printed by `skills update -g` leaves destinations and install mode to the installer. In testing with `skills@1.11.0`, it added a shared copy and replaced a Claude Code copy with a link while preserving the reviewed bytes. The shared copy also makes the Skill visible to Codex, Grok Build, OpenCode and Pi. Use `pitbox sync` to refresh Pitbox-managed Skills. See [Installer updates](docs/site/how-to/installer-updates.md).
- `npx` fetches the installer and its dependencies at run time. Pitbox checks the installer's name, exact version and entry file; neither the installer nor its dependencies are pinned by integrity, so `tar` and the other dependencies float within their ranges. Open decision for a later release.
- Registry lag in the history: foreign uncommitted changes, invalid workspace data or a staged change to `registry/skills.yaml` can leave generated files out of the commit. The warning names the cause. For a staged generated file, Pitbox prints a cached diff and a command that shows the staged version. Per-row registry commits remain an open decision.
- One workspace manages the global agent folders of a machine. Do not install into the same global folders from a second workspace, and do not run the external installer while Pitbox syncs.

## 0.1.0

**Released 2026-12-11.** The first public release provides one local, Git-versioned workspace of Agent Skills, scanned before installation and synced into five coding agents. Changes since the first preview builds come first; the release overview follows.

### Added

- The npm package is `@pitbox/cli` (`npm install -g @pitbox/cli`); the command stays `pitbox`.
- `pitbox project install <skill>` and `pitbox project install --source <owner/repo>` copy reviewed Active Skills from your workspace into the current project: `.claude/skills` for Claude Code, `.agents/skills` for Codex, OpenCode, Pi and Grok Build. Try a Skill in one project before you make it global, without downloading it again. `pitbox project status` shows which project Skills match the workspace, and `pitbox project remove` deletes project copies. A differing copy is replaced or removed only after a preview with the file diff, and a backup is kept. Copies never contain `skill.yaml`. See [Project Skills](docs/site/how-to/project-skills.md).
- The operator Skill (0.1.20), the plugin reminders and the MCP server instructions know the project flow: "install X only in this project" maps to `pitbox project install`.
- `pitbox pack publish <pack> --repo <owner>/<name>` publishes a Pack as its own GitHub repository after one reviewed apply: private by default, `--public` only when chosen and shown as PUBLIC. The first run creates the repository with `gh`, later runs push a new commit. The plan binds the tree hash, host, repository and visibility. GitHub is the supported host (`--host github`). Pitbox never reads or stores tokens. In the UI, a Pack's menu offers **Share as repository**, which opens **Publish to GitHub** (with a Private/Public choice) and **Export** through the same reviewed plan and shows the repository URL.
- Whole Sources in one reviewed step: `pitbox add <source> --install <targets> --accept-findings` reports High finding locations (rule, file, line) and records the acceptance for exactly the reviewed bytes, then activates and installs every Skill. `pitbox activate --source <id|owner/repo>` activates every Inbox root of one Source; `pitbox sync-all --source <id> --target <target>` installs eligible Active roots in batches of at most 100. See [Install a whole Source](docs/site/how-to/install-a-whole-source.md).
- MCP `lifecycle_request` gains action `install-source` (`source: owner/repo`, `targets`) for published Packs and other GitHub Sources. Approval (`pitbox requests approve`, UI Agent requests) runs the same reviewed `add --install` plan; High findings need `--accept-findings` at approval and never come from the request.
- Packs get a stable `id` and a `published` record (`host`, `repo`, `visibility`, `commit`, `at`) in `registry/packs.yaml`, shown by `pack show` and `pack list`. Older files get an id on their next write.
- Every Skill records where it came from as an opaque Source key, `provenance_meta.source_id`: `github:<owner>/<repo>`, `folder:<hash>`, `archive:<hash>`, `installed:<target>` or `agent:<label>`. `pitbox status --json`, `registry/install-status.json`, the UI registry data and the MCP tools `registry_status`, `registry_search` and `skill_detail` return `source_id` and a display `source_label`. Older manifests are not rewritten; their key is derived when read. Neither field contains a local path. See [Source provenance](docs/site/reference/source-provenance.md).
- `pitbox remove <name...>` and `pitbox remove --source <owner/repo>` remove Skills from the workspace in one reviewed plan: uninstall every managed agent copy, delete the folder under `skills/`, drop the Skills from Packs (an emptied Pack stays with a warning) and refresh the registry. Apply with `--yes --expect <plan_ref>`. Copies that differ from the workspace, links and bundle members named alone are refused. The UI offers **Remove from workspace** in the row menu, the Skill page and the selection bar, and MCP `lifecycle_request` accepts `action: "remove"` for the owner to approve.
- One Inbox review in the UI: **Inbox → Review N Skills** groups new Skills by Source, collapsed, with every eligible Skill preselected. One checkbox selects a whole Source; expanded Sources page and search inside the group with selected / matching / total counts; Bundles show their nested Skills read-only; deselections survive a refresh. After **Activate N Skills**, the receipt offers **Install in agents** for exactly the activated Skills, in reviewed plans of up to 100 Skills with one combined result.
- `pitbox init <path>` records the default workspace, so the CLI and agents find it from any folder. Run it once on an existing workspace to make it the default without changing Skills.
- Selecting a bundle member for activation now names its bundle; the UI offers to review the whole bundle in the same dialog.
- The MCP server tells every connected agent, including small and local models, to manage Skills through the pitbox CLI instead of copying folders.
- Skill pages in the UI open faster: file reads resolve the Skill folder through the registry instead of walking the whole workspace.
- `pitbox activate <name...> --accept-findings` lists the High findings of Inbox Skills and records your acceptance for exactly those bytes on apply. The UI activation dialog offers **Review the risks**, lists each finding and asks you to confirm before it activates.

- Preview and apply bulk tags from a JSON file with `pitbox provenance set --labels-map-file <path>`, including files saved by Windows PowerShell 5.1.

- Register a native Skill as active with `pitbox adopt <name> --activate` or `pitbox adopt --path <dir> --activate`. Review one plan and keep existing agent copies byte-for-byte unchanged.
- Use `--brief` or `PITBOX_OUTPUT=brief` for one-line agent summaries. Inspect saved details with `pitbox ops show <op>`.
- Reuse a reviewed remote `add` fetch for ten minutes while rechecking the plan and source bytes before apply. Longer text scan reports summarize repeated findings, and MCP search stays within 2 KB.
- The local UI ships as experimental (alpha) in v0.1.0; the CLI and MCP server are the stable core.
- Review and confirm Update & sync Active in the experimental UI, then follow progress and per-Skill results in Operations.
- Review a full Inbox selection with one preview, confirmation and results dialog.

- Keep Skill search, filters, details, Packs, Installations and the Inbox available during a workspace write. Operations names the running task, and write controls explain the wait and re-enable when it finishes.

- Track bulk import of installed Skills with progress, cancellation and a result for each Skill. Review High findings before adding Skills to the Inbox.
- Validate all eight MCP tools over stdio during a tracked write and check project opt-out and malformed arguments.
- Add an offline library-preview check and an opt-in Claude Code and Codex end-to-end run that records local release evidence.
- Plugin reminders and the Hermes registry Skill now tell agents to use `--json` for non-interactive Pitbox CLI calls.
- Follow long writes from the Operations indicator, open results from the completion notification, and cancel at the next item boundary while retaining completed items.
- Cancelled batch updates, syncs and activations report `data.cancelled` and `not-run` items, and exit with code 1.
- Use `activate --clean-inbox` to review and activate Inbox Skills with no unapproved High findings.
- When a write is already running, the CLI, web API and MCP give the same busy message: what is running, how far it is, who started it, how long ago and the time left, plus a structured `current_operation` for agents. Agents can still queue requests while a write runs.

- Track long Skill writes across CLI status, JSONL progress, the local operations API and MCP registry status. Recover the last checkpoint after an interruption: `pitbox status` names the Skills already done and the next command, reads no longer wait for a running write, and a stale lock is released only when its process is gone or the process ID was reused.

- Mixed CLI updates and strict sync previews keep eligible Skills actionable and report each blocked Skill. `library install` receipts reflect each destination. Import review shows redacted excerpts and offers a reload when a selected source changes.

- Review installed Skills with severity totals, finding filters and per-Skill exclusion. Confirm once to add the selection to the Inbox. Reviewed intake can record explicit acceptance for exact bytes with `--accept-findings`. Stale reviews identify the affected selection and offer a catalog reload. Install and refresh recheck the reviewed bytes after backup.
- Review and activate large Inbox selections in one batch, with one receipt and show Skills blocked by High findings before confirmation.
- Review one activation for a Source or a selection, with individual results. In the CLI, use `activate <name...>` or `activate --source <source_id|owner/repo>` (legacy `--library` for one Bundle) to preview the same batch operations.

- Resolve Pitbox integration settings across global, project and local scopes. Preview scoped writes and use doctor to check the active binding.

- Streamline Connect agents with branded setup guidance, a local server check with recovery hints, and configuration examples that use placeholders.

- Record source provenance on intake and update, including the declared author, pre-prefix coordinates, source digest and scan fingerprint.
- Show the declared author, verified source owner, Bundle, display-only prefix and source date in the Skills table and reader.
- Add a synthetic UI capture harness for repeatable screenshots and `npm run test:ux` for browser checks of dialogs, journeys and design rules.
- Import review: dedicated Review, Resolve and Confirm page with windowed rows and cancellable comparisons.
- Group CLI scan findings by Skill with a summary, hidden counts, severity and sort filters. JSON adds suppression metadata; strict gates and scan receipts still cover all content.

- Add a single-Skill removal how-to, manual retirement steps, strict-mode rescan guidance, adopted-source repair instructions, and private Pack backup/restore plus machine-local request guidance.

- Add an agent setup guide with prerequisite checks, user choices, reviewed adoption and installation plans, stop conditions and recovery guidance.

- Add an isolated Pack-bearing concurrency regression with real CLI/MCP readers and one confirmed proposal writer. Verify controlled Busy responses, fresh results after completion, unchanged Pack bytes and membership, canonical integrity and untouched temporary harness copies; this adds correctness evidence without a mixed-load or performance claim.

- Select installed Skills in the local app before staging: whole-unit checkboxes, explicit divergent-source choices, audited bounded comparison and strict findings feed the existing confirmed batch. Selection changes discard old plans; incomplete discovery and invalid sources block adoption. Receipts separate selected, adopted and deferred units; missing or incomplete receipts show an unknown outcome without automatic retry.

- Review installed units before normalization with `adopt --all --catalog --json`, including root/member name conflicts and per-source errors. Select reviewed sources with `--sources ID_A,ID_B`; source fingerprints and the selection plan are rechecked under the write lock before one isolated batch stage. Excluded sources stay untouched, incomplete discovery and stale selections refuse, and receipts distinguish selected, adopted and deferred units.

- Install a Skill in one reviewed command: `add --install <targets|default>` covers staging, activation and sync in a single plan, and a terminal run without the option offers the same step after staging. Success names the workspace root and the harness folders written.

### Changed

- JSON output of every command names scan findings by rule, severity, file and line (and `location`) only, never by excerpt, including `pitbox scan <name> --json` (OWASP LLM01: Skill text never reaches an agent as instructions). Text mode keeps its escaped excerpts, and the local UI still shows excerpts to people. Contract change: plan findings carry `{rule, severity, file, line, location?}` and `scan-finding` warnings no longer carry `excerpt` (see [JSON contract](docs/site/reference/json-contract.md)).
- Brief previews tell the truth about the plan: `did` names only the Skills the apply takes (`Installs 3 Skills: alpha, beta, delta; gamma stays in the Inbox`), `warn` names each High finding as `gamma: prompt-injection SKILL.md:8` (three at most, then `+N more`) and `N other warnings` names their types. A `plan-stale` apply hints "Apply with exactly the options of the preview (for example --accept-findings), or preview again".
- Operator Skill 0.1.19: Source recipes point to the Registry projection or MCP for the Source key, with guidance for findings review, removing Skills and Pack publishing. Removal reports when a Pack ends up empty. The whole-Source install recipe takes the findings from the same preview's brief `warn` or `--json`; `pitbox scan <name> --json` is gone from the recipe, and the agent asks the user to open the Inbox review or run `pitbox scan <name>` themselves instead of running it, so flagged text never enters the agent's context.
- Brief previews of `remove` and `pack publish` say what the apply does: `Removes 4 Skills (a, b, c +1 more) from Claude Code, General agents; updates Pack kit`, `Publishes kit to me/kit (private)` (or `PUBLIC`), or `Already published, nothing to do`, with `next: "Review, then apply with --yes --expect <plan_ref>"`. Brief usage errors end at a word boundary and point to `pitbox <command> --help`. Install previews name agents by display name (`Will load in: Claude Code`).
- `add` and `ingest-from` refuse a repeated `--skill` with `invalid-arguments`: use one `--skill` per call, or bring the whole Source with `--install` and turn off what you do not need. Intake messages say Skill instead of "unit".
- Help: `activate --library <id>` is marked legacy (Bundles from before v0.1), `remove --help` shows `--expect <plan_ref>` and capitalises Bundle, and `pack export` generates a "self-contained" repository. On a phone the Inbox review hides the Description and Status columns.
- `remove --source` uses the same Source selector as `activate --source` and `sync-all --source`: a source ID, `owner/repo` or a GitHub URL.
- The `pack publish` preview runs the same link check on the managed cache folder as the apply and warns with `unsafe-path`; the apply keeps refusing. The text preview names the destination as `owner/repo on GitHub`. The "No Pack LICENSE supplied" warning appears only when the Pack copies at least one Skill.
- CLI wording follows the glossary: intake says "Found N Skills in skills/." and "Will stage N Skills in the Inbox", never "skill units" or "harness installation"; help lists `skill-files` as "List the files of a Skill folder", marks `library list|install` as legacy (Bundles from before v0.1) and shows `pack create <name> --members a,b [--description <text>]`. `pack list` without `--json` prints one text line per Pack, and `--skills` is accepted as an alias of `--members`.
- The Inbox review shows "Checking findings…" while counts load and "Refresh to retry" once the background check gives up after 8 attempts; finding counts refresh after workspace changes and are never cached on a failed scan.
- Group counts read "N in Inbox · M of T active".
- One label "Add a source" opens the Inbox import.
- The Inbox review marks Skills with High findings (row badge and a per-Source count with the same words, "1 High finding" or "3 High findings"), uses its own columns (Name, Description, Findings, Version, Status) and offers **Add a source** as its only header action. Finding counts load in the background, so a cold read never waits for the scan. The Bundle column names the Bundle of nested Skills from their folder.
- Brief name lists say how many names they hide (`+N more`), mark Off Skills (`status --brief`: `Skills: 5 (2 off): ...`), and a plan with accepted High findings says `accepting 1 High finding: <names>` (one spelling, singular or plural, in brief, text summaries and the UI), so no installed Skill looks excluded. After a partial `add --install`, the brief `next` names `pitbox activate <name> --accept-findings`, then `pitbox sync <name> --target <targets>`.
- Privacy first for Packs: a private `pack publish` never changes member manifests. A public publish or `pack export` lists `Will mark as shareable: <names>` and sets `publication: eligible` for exactly those Skills only after the push or export succeeded; a failed push leaves member manifests intact. A member marked personal blocks with `marked personal (<flags>)`. An interrupted first publish whose repository already exists retries as a push. Repository names must start with a letter or digit, and the publish cache refuses links.
- Adopted `.skill` and ZIP archives get an `archive:<hash>` Source key. After an accepted apply, brief output carries no `next`; previews with High findings say "Ask the owner, then preview again with `--accept-findings`".
- A missing own folder of an agent (for example `~/.config/opencode`) fails with that folder name and the hint to install to `--target agents` (General agents).
- `activate --clean-inbox` prints one `SOURCE <label>: N eligible, M blocked` line per Source (`data.sources`), bound to the plan reference.
- `update <name> --check` runs on uncommitted changes and warns that the apply will refuse them.
- `remove` is a `stable` command in `pitbox --help`, next to `add`. Help calls `deactivate` "Uninstall and turn off" and `deactivate-selected` "Turn off selected Skills (uninstall)", so only `remove` deletes from the workspace.
- Docs, help text and the operator Skill use the glossary words only: Source (where Skills came from), Bundle (a Skill with nested Skills), Pack (your own collection), Activate, Install, Turn off, Remove. The `library` field and commands remain available for legacy Bundles. A glossary test blocks the retired words in public files.
- `grok-build` is accepted as an alias of the target ID `cursor` (Grok Build) in CLI `--target`, `--install` and `--harness`, MCP `lifecycle_request` targets and UI intents.
- `add --install` without `--accept-findings` marks Skills with High findings `will_skip: "scan-high"` in the preview and never plans them for activation or install. A partial apply exits 1 in text and JSON; brief output names `done` and `skipped`. Brief output never offers a plan reference when every Skill is blocked: it says "Nothing to apply: N blocked by High findings". The `scan-high` hint for Inbox Skills names `pitbox activate <name> --accept-findings`. JSON install previews show findings without excerpts.
- Installer batches hold at most 100 Skills.
- A Pack can contain only references to external Skills. The export and publish previews list each member as copied or referenced with the reason, and users can install a references-only Pack through `pitbox add <owner>/<repo> --install <targets>`. `pack export` works without `--out` (managed folder outside the workspace) and now suggests `pitbox pack publish` instead of a public `gh repo create`. The layer contract defines the Pack release gate.
- A Source without a root `SKILL.md` that holds several Skills always imports them as separate Skills that share one Source key, in text mode, `--json` and the UI. An authored root `SKILL.md` with nested Skills imports as one Bundle. The setting `ingest.library_ask_on_rootless` is accepted but has no effect; `pitbox doctor` warns while it is set. The `auto-flat-staging` warning is gone.
- The UI marks an uploaded archive as already imported only when its bytes match the imported Source, so a new archive with the same file name can be imported.
- The Skills page groups by Source, Bundle or Status. The UI uses Install for agent copies and Skill folder for a single Skill’s files. Uploaded files show their state as badges. The Inbox review activates the selected Skills by name, so High findings always reach **Review the risks**.
- Cursor is shown as Grok Build, the name its Skills docs use (docs.grok.com, checked 2026-12-15), with the Cursor logo. The target ID stays `cursor` for `~/.cursor/skills`. Hermes shows the official Hermes Agent mark, and General agents uses an agent icon and leads the installation columns.
- The General agents tooltip in the local UI now also lists the other agents that read `~/.agents/skills` according to their own docs (checked 2026-12-04). Docs state which targets use the pinned `npx skills` installer (Claude Code and General agents) and which get a local copy (own folders of Pi, OpenCode and Grok Build), and the UI screenshots show the v0.1.0 interface.
- Piped CLI JSON is compact and terminal JSON is indented. Everyday reads preview long lists and report omitted counts. Use `--all` for full status, search, registry and audit lists, and `--verbose` for the full adoption list or doctor diagnostics.

- Pitbox mirrors `pitbox_schema_version`, `pitbox_created_at` and `pitbox_updated_at` as strings in SKILL.md metadata. `author` and `version` keep their names. Run `pitbox metadata-sync --all --yes` once to migrate older workspaces. Existing installed copies stay comparable in the audit.
- Show installation snapshot feedback once per page and explain when no agent folders are detected.
- `update --all` now excludes Inbox Skills and reports their count. Updates to GitHub-sourced Active and Off Skills keep their lifecycle. Existing Active installations refresh by default. Pass `--no-sync` on check and apply to defer refresh.

- Bind CLI sync reviews to the files each target copies and all inventoried bundle manifests. Update and snapshot restore also bind the workspace bundle manifests. Stale reviews return an actionable `plan-stale` diagnostic. Import review lists every location for repeated findings and includes those locations in the remaining count.
- Keep reviewed batch activation under one workspace lock and queue local Skills reads around it. Use the install target's file set to verify staged copies, while checking the full source for High findings.
- Speed up Inbox activation of whole Sources at workspace scale. Inbox activation returns a receipt for one or more Skills. Polling reads the final item outcomes after the workspace lock is released. If a Skill write runs out of disk space, activation stops and reports the partial result with a recovery hint.
- Show remaining import findings by severity, describe the risks of each High finding type, and report verified `library install` (Bundle) destinations in the CLI summary.

- Activation and installation block High findings without approval for the current bytes. Sync and Update report blocked installs alongside completed work.

- Include per-Skill results in JSON receipts for bulk updates, intake, sync and removal. A partial receipt lists completed items alongside blocked or unsuccessful items and their recovery hints. Add rechecks the reviewed staged bytes before activation, and saved sync and removal receipts are validated and redacted before display.
- Summarize complete, mixed and unsuccessful batch results in the local UI. Keep each affected Skill, its recovery hint and its code visible when intake exceeds scan limits or a reviewed plan changes. Report malformed Skill names with a fixed label in selection results.

- Share diagnostic redaction across MCP, CLI errors, and the local UI. MCP redacts local paths in field names and values and omits the drift report hostname. The local CLI keeps actionable paths and masks credentials and untrusted source values. UI errors omit request data. Unexpected errors show a stable recovery message, and access denials provide a specific hint. Invalid manual update sources identify the `--from` option and explain how to fix it.

- Reduce the local MCP catalog to eight tools. Use `lifecycle_request` with `action: "sync"` to queue installations for owner review and separate application. Retired calls return migration guidance. Invalid arguments identify the field before any request is queued.
- Use Agent wording and shared agent marks across the local UI and product guides. Keep existing commands, configuration keys and install folders.
- MCP registry search includes Inbox Skills and reports declared origin, verified global scope and distinct same-name copies identified without machine paths. Search skips Retired Skills and sanitizes legacy provenance. Skill detail continues to read the canonical workspace Skill.
- Global deactivation removes verified agent copies and marks the retained Skill Off. Reactivation turns it on in place before a separate install review.
- Bulk sync refuses stale plans when a selected Skill or bundle member goes Off. Global deactivation points to related copies that must be reviewed first. Pi and OpenCode Skill detail expose Off, and Pack export and update give a recovery hint when Off prevents export or rollout.

- Inbox is the lifecycle for Skills awaiting activation. The CLI, MCP and workspace use `inbox`, and source drops go to `ingest/raw/`.

- UI: default scans to High with counted lower-severity disclosure, session filter, file grouping and bounded excerpts; clarify known installation differences in the Skills banner and centralize readable status badge colours.
- Keep guide tabs at a fixed height, move Source into the Skills filters, and show installed agent counts with logos and a quiet snapshot age beside Refresh. Installation changes and failed checks retain visible warnings.
- Adoption catalogs classify content independently of line endings and timestamps, with conflict summaries and newest-copy hints.

- Clarify the README's user-owned, portable Skill workspace and scan limits. Align its video and poster with the selected full-length v6 film, using a delivery derivative under 10 MB with recorded provenance.

- Keep npm installation first across setup guides, label the reviewed-archive route for maintainers, and specify the default folder and expected audit columns for the README trial. Move UI refresh and import-conflict internals into maintainer sections, qualify Git initialization, remove the new-machine time promise and include more agents in the v0.2 summary.

- Explain Pitbox before the walkthrough, use a five-step diagram and benefit links, and give one bundled-Skill first try with an audit. Shorten the public roadmap, order navigation by task and separate maintainer details from user instructions.

- Rewrite the README around setup and daily use, replace the hero with the current walkthrough, and add workspace discovery, switching and team guidance.
- Reorganize public documentation by task, consolidate agent setup, correct capability and roadmap claims against v0.1, and check public navigation and exported links.

- Restore the full "All your Skills. One home. Every agent." slogan and npm-first release instructions. Keep candidate archive installation in the installation guide, reserve npm and CI badges for the owner after publication, and define Pitbox once before explaining its interfaces.

### Removed

- GitHub Copilot is not a Pitbox target in v0.1.0 (early preview builds supported it). Copies in `~/.copilot/skills` stay in place. Delete them by hand if you no longer need them. `pitbox doctor`, `pitbox status` and the Health card warn while `registry/harnesses.yaml` or a Skill manifest still lists it.

### Fixed

- The MCP server sends its last reply in full before it exits when the client closes its input. On macOS, replies larger than 64 KB were cut off.
- `add`, `ingest-from` and other intake commands work on macOS again: the temporary folder behind the `/var` system link no longer trips the link guard. Links inside a Skill or the workspace are still refused.
- The pinned `skills` installer can no longer be replaced by a planted `node_modules/.bin` in a parent folder of the temporary npm directory. If npm finds the package without its executable, Pitbox stops with an error instead of running whatever npm puts next on PATH.
- Intake reports when a source has no Agent Skills and names the source-relative `SKILL.md` when its frontmatter is invalid. No temporary path or YAML excerpt appears in these errors.
- Capped status and harness audit lists show the visible and total counts and point to `--all`. Brief provenance output points to the full JSON list.
- Compute both Skill bundle fingerprints in one traversal while preserving existing hash values. `status` at 530 Skills went from about 14 s to 7 s on Windows; at about 1,400 Skills reads still take around 30 s (further speed-up planned for v0.1.1).
- Pitbox quotes mirrored frontmatter strings that YAML 1.1 readers could interpret as numbers or dates. `pitbox validate` warns about names over 64 characters, descriptions over 1024 characters and non-string author metadata.
- MCP `skill_detail` and `request_status` return specific errors and recovery hints when a Skill name or request ID is missing from the workspace.
- `pitbox status` shows deactivated Skills as **Off** in terminal output.
- `pitbox connect claude-code` recognises the "No MCP server named" reply of current Claude Code versions, so first-time setup no longer stops with "Cannot inspect the existing Claude MCP entry".
- MCP `registry_status` and `drift_report` page large results (`limit`, `offset`, `paging.next_offset`) and return compact JSON; `drift_report` accepts `name` and `drifted_only`. At 600 Skills a call now returns about 55-65 KB instead of up to 1.3 MB, which agents could not read.
- `update --all --check` now marks a Skill with uncommitted workspace edits as `uncommitted-changes` instead of offering a plan whose apply failed with a generic error.
- Explain missing or outdated MCP harness audit snapshots and give agents the command to refresh them. Unexpected audit errors without a code now keep their original diagnostic instead of being reported as `harness-audit-missing`.
- Put the running-write notice under `notice` in successful MCP registry status responses so clients can use the Skill data alongside it.

- Registry, search, Skill detail and MCP reads no longer wait for a running write. Agents receive `operation_running` and `current_operation` while a tracked write runs. Registry and audit report `stale` and `snapshot_age`. A Skill in the rename gap returns retryable `skill-swapping`. Request approval stages the full Skill bundle before publishing it.

- Keep workspace views usable when a read fails. Show the recovery step and code with Retry, including for a legacy layout. Keep the previous complete import catalog visible during background refreshes.
- Preserve Skills filters and selections when clearing them in Inbox review. Return keyboard focus to a neighbouring Source when activating a selection removes a Source.
- Keep eligible Skills reviewable when another intake item has an invalid name, and keep unsafe names and nested paths out of scan-limit refusals.

- Show the shared spinner during Check sources until the result or error appears. Connect agents distinguishes an interrupted server check from a server-reported block.

- Keep reviewed update references stable across fresh GitHub clones and reject them when the source or resolved install destinations change. Refuse installation if a destination changes during confirmation for update or sync. Keep adoption references stable beside invalid archives and require a fresh preview when archive bytes change.
- Return safe MCP errors for corrupt workspace data and rejected proposals, and redact percent-encoded local paths from error messages and hints.
- Redact scheme-relative network paths with Windows shares ending in `$`, including dotted hosts, and keep ordinary scheme-relative web assets visible in MCP and UI output. Recognize URL userinfo in one-letter schemes and JSON-escaped URLs, mask credentials in Unicode-escaped JSON fields, and limit disabled-project MCP metadata to known binding sources.

- Remove source URL queries and fragments from CLI retry commands and accept existing local provenance paths containing a hash.
- MCP filesystem errors use `workspace-io-error` and keep machine paths private.
- Before the first v0.1.0 publication, corrected the MCP `drift_report` contract for privacy by replacing machine-specific location fields with per-Skill opaque `copy_ids`.
- Trim surrounding whitespace and reject unsafe source URLs before previewing or saving provenance.
- Skills shows one loading state until the inventory, installations and Packs are ready, including on Refresh. The refresh result stays visible until dismissed. Clearing filters from an empty result returns keyboard focus to search. Turn-off confirmation names how many Skills will change.

- Import preserves manual conflict choices during Select newest, prioritizes attention, restores keyboard focus, separates bundle findings, bounds caution memory and comparison responses, and distinguishes invalid selections from changed fingerprints.
- Import comparisons keep surviving CLI processes in quarantined capacity slots, bound queue and execution to one deadline, validate memory-limited worker responses, distinguish cancellation, timeout and source changes, and avoid duplicate no-base diffs; catalog reason text belongs to the UI.
- Align import comparison with Copy 1, select explicit copy choices, remember High findings for the browser session, and clarify staged results, installed agents and repeat imports.
- Keep local import checks responsive with bounded CLI lanes, enqueue deadlines, cancellable comparison workers, and path-free source reasons.
- Clarify import decisions, retained High findings, source repair hints and unknown outcomes; simplify action hierarchy and split import UI state and panels.
- Preserve all scan finding severities in API responses; compare requested adoption copies with bounded short-lived caches and cancellation. Generate catalog line summaries in linear time.
- Installed Skill review: disjoint result counts, recursive bundle findings, High exclusion, chosen copy labels, undo newest, cancellable automatic diff loading, elapsed progress and next actions after adding. Changed files appear immediately; full diff loads automatically for the selected pair (deliberate B3 deviation from on-demand loading).

- Compare audited installed copies under Windows 8.3 temporary paths using the same realpath resolver as the audit; retain exact audited membership and link checks. Correct the staged-import test to expect the canonical archive path.

- Fix adoption rejecting ordinary Skill directories below aliased parent folders,
  including macOS temporary roots; direct source links remain blocked.

- Label the README video as a launch film and give maintainers a numbered first-publication runbook. Explain the 7-day artifact window and partial-rerun attempt mismatch: inspect registry state first, then prepare a fresh candidate only if unpublished, with fresh owner approval.

- Raise the UI Nuxt minimum to 4.6.4 with its required Nitro 2.13.6, Archiver 8 and Rollup 4.67.4 dependencies. Preserve unrelated locked versions and optional platform packages. Add raw malformed-page-path HTTP and isolated workspace-resolution regressions for the two Nuxt advisories; keep the separate Forge/deepmerge dispositions and require fresh release gates.

- Prepare the npm release archive before protected upload approval. Bind its manifest, checksums and public product origin to the same run; reject altered or missing artifacts without rebuilding, using pinned Node 24 artifact actions. First-version tag pushes prepare only; explicit v0.1.0 bootstrap uses a short-lived protected token, followed by OIDC-only later releases without token fallback or fetch retries. Align the npm description with the existing README introduction.

- Show selected upload filenames and built-in readable sizes inside the drop area, with a full-name tooltip for truncated names. Rename the Installations bulk entry to **Bring installed Skills…** and explain that filters do not carry over and selection starts empty.
- Add collapsed **Other agents and remote hosts** guidance to Connect your agent: Hermes, SSH-only stdio access from Docker/containers or a VPS, and a generic config generated from the local package/workspace paths.
- Route external Skill installation requests through advisory `pitbox add` previews in all plugin reminders and operator Skill copies (operator version 0.1.4). Require plan confirmation and target choice; ask before fallback when the CLI is missing. No blocking hook or command interception is added.

- Branch uninstall instructions by lifecycle so adopted staged and retired installations can be removed without activation. Distinguish retaining installed Skill copies from removing them, with a final audit for either choice.

- Report Skill load and validation failures alongside healthy inventory in registry JSON and MCP `registry_status`. Skills and Inbox show affected names, safe bounded reasons and repair/Refresh guidance instead of silently omitting broken Skills.

- Render Skill file-edit reviews with the shared coloured diff viewer and lifecycle badge; omit empty version/lifecycle fragments for registry entries. Put optional import fields under Advanced with information tooltips, validate archive drops before upload, and retain selection/target names in upload reviews. Prove uploaded name conflicts and existing archive bounds through the actual CLI; explicitly reject ZIP symlink entries. Add **Bring installed Skills…** to the Not in workspace installation filter, opening the existing full-catalog selection and confirmed strict batch flow.
- Preserve upstream identity and path mapping when recovering an audited installed edit of the same Skill, keeping GitHub Skills in batch update scope. Record the harness-copy recovery through existing change history and ledger entries; warn before deliberate replacement changes source tracking.

- Correct proposal approval and staged lifecycle documentation, including the Skills Studio comparison and troubleshooting: proposal approval applies reviewed, scanned files; lifecycle/sync approval records a decision only. Staging preserves existing installations, and Manage in agents can review activation and installation together. Document `--allow-findings` for request approval only and guard the corrected wording against regressions.

- Budget selected adoption against the complete Windows confirmation command before scanning, using the actual package and executable paths. Bulk and manual selection share the displayed installation limit (never above 500); oversized batches require an explicit smaller selection. Cleanup attempts every owned temporary copy and releases the action lock without replacing the staging outcome; successful receipts retain adopted counts and separate cleanup warnings. Unsupported root/member names over 128 characters remain bounded, nonselectable findings without hiding valid catalog neighbors or inventing shortened identities.

- Add explicit **Select conflict-free units** and **Clear selection** controls to installed-Skill adoption. Start with no selected units, preserve manual exclusions and source choices, exclude every root/member collision participant and differing or invalid copies from bulk selection, and show whole-unit counts and remaining individual decisions. Keep the 500-unit bound, discard old plans on selection changes and lock selection during execution; strict review and confirmation remain required. Clarify fresh preview references in the adoption command examples.

- Isolate CLI test fixture harness configuration paths alongside their synthetic home and workspace, preserving explicit test overrides and existing divergent-copy assertions under an outer test environment. Product path resolution is unchanged.

- Hold the existing workspace lock throughout full and scoped audit observations and registry reports, including report publication and terminal output. Competing Pitbox writers receive Busy and can proceed after a fresh explicit confirmation. Rebuild each needed UI report once per server start so external path adoption appears after startup or Refresh without a separate report command; retain ordered scans, shared pending work and warm navigation caches.
- Expose existing single-unit import selection and full target names in the UI, bind confirmation to the reviewed choice, and retain upstream provenance. Link bounded validated root/member conflicts to existing workspace entries without retrying writes. Add an explicit repository/source filter over loaded Skills, safe source links, and clear ZIP/local/unknown-origin labels. Root naming does not rename nested Bundle Skills or existing workspace Skills.
- Preserve the selected source IDs in adoption's generated text confirmation hint, including its strict scan mode and reviewed plan reference.

- Name existing workspace Skills and recovery steps directly in import conflict errors. Report bounded root/member conflict identifiers and separate unit/name counts for clients; refuse invalid names separately without echoing source names or paths. Preserve whole-bundle refusal, partial/strict selection, single-unit rename, scanning and overwrite protection.
- Bind `adopt --path` confirmation to isolated, scanned source bytes and recheck the source, template and fresh registry under the write lock. Changed companion files, new name collisions and link swaps refuse before staging or recording receipts; explicit source selection preserves installed copies.
- Refuse GitHub folder traversal with backslashes or mixed separators before Git runs; reject linked clone folders and linked Skill paths. Prepare imports in a disposable copy so previews, cancellation and scan failures preserve source and clone files while ordinary subfolder imports retain their upstream identity.
- Order full UI registry and audit rebuilds, share pending audits with Manage, and reject results invalidated while running. Preserve the audit start-time freshness check across display routes, keep external Busy errors structured, and distinguish installation loading, refresh, previous results, failure, unknown and verified absence. Manage verifies refreshed data before announcing completion; confirmed changes are never retried automatically.

- Make the notices scheduling regression deterministic by completing unblocked fixture reads synchronously, retaining sibling progress, complete ownership evidence, bounded reads and output checks.

- Share the notices generator's eight bounded source-read slots across files within large packages. Complete ownership evidence and licence bytes remain unchanged; regeneration keeps its existing 60-second limit.

- Clarify prepublication installation from the reviewed local archive, adoption of existing Skills in bounded batches, deliberate install-target selection, and the Node, platform and Hermes integration limits.

- Fix UI test portability by canonicalizing test-owned temporary directories, checking shipped lifecycle badges without private design files, and keeping scan metadata private while preserving exact preview destinations on POSIX and Windows.

- Fix the package gate's recognition of quoted installer child commands, and reduce redundant recovery-test setup and final reads while retaining both failure journeys and their integrity checks.

- Read notices package manifests and sources through native `fs.readFile` with `node:util`'s `promisify`, retaining eight independent slots, complete ownership analysis, deterministic bytes and refusal before writing on read errors. The existing regeneration deadline is unchanged; performance must be verified on the release candidate.

- Run the root notices test file before the other root tests using native Vitest project groups, avoiding overlap within the suite while retaining every test, the remaining files' four-worker pool, the separate package gate and all existing deadlines.

- Accept npm 11 array and npm 12 name-keyed `npm pack --json` manifests in packaging, release artifact selection and package checks; reject empty, ambiguous, foreign or malformed manifests while retaining package-content, privacy, integrity and size checks.

- Diagnose adoption text-preview test failures with exit status, spawn error, signal, stderr, stdout and elapsed time; require exit 0 alongside the existing plan command. Isolated filesystem-fault regressions verify refusal and unchanged data without claiming a cause for historical empty output.
- Resolve Edit's own temporary preparation directory before checking its candidate, allowing macOS temporary-directory aliases while continuing to reject linked proposals, linked bundle entries and hard-linked files.
- Keep offline demo and notices regression fixtures portable across Linux and macOS: replace demo path tokens without rewriting temporary paths, verify the stubbed installer arguments, and canonicalize notices fixture paths so negative build checks execute through temporary-directory aliases.
- Isolate test installation targets from the caller's XDG and Claude configuration overrides so OpenCode coverage prepares the same temporary folders that the CLI uses.
- Require a completed exit code of 1 for generated-command stale-plan E2E checks; report shell spawn errors, signals, elapsed time and whether the argument recorder started instead of only reporting a missing refusal message.

- Explain duplicate ZIP and .skill uploads as an existing staged filename, with guidance to review that file or rename the upload, instead of incorrectly reporting a scope or revision change. Keep overwrite refusal and fresh-preview guidance for other conflicts.

- Keep third-party notices reads active for at most eight packages, starting the next package as each slot becomes free instead of waiting for the slowest package in a batch. Preserve complete source analysis, deterministic notice bytes, build-tool ownership evidence and the existing regeneration deadline. Propagate read failures before writing notices.

- Compare explicit Pi, OpenCode and Cursor targets in their own installation folders, matching `sync --target`; keep `agents` and its `codex` alias on the shared folder. Missing copies fail without falling back or changing files.

- Document recovery when a failed new installation leaves a partial bundle: ordinary sync previews can succeed with a conflict, application refuses replacement, and a fresh reviewed `--replace-divergent` plan repairs it with a backup. Shared root, E2E and five-cycle stress coverage now checks both early and late failures, complete bundle bytes, and unchanged source and neighboring installations.

- Serialize the Skills page's registry and installation-audit refreshes so its own CLI calls do not contend for the workspace lock. Ignore repeated in-flight refresh clicks; keep failure feedback and explicit retry. Snapshot age is not realtime change detection.

- Show captured installer stderr in text-mode sync failures, stripping terminal control sequences while retaining nonzero exit and valid JSON. A failed `add --install` keeps its active source and can recover through reviewed `sync`; regression, E2E and repeated stress coverage exercise that path.
- Reject build-only `deepmerge` modules in shipped UI bundles; document the current build-time advisory instead of an obsolete audit finding.
- Clarify multi-workspace global installation limits, upstream `skills` capabilities and the clean-export publication boundary.

- A refused sync names its own reason and next step: a staged Skill reports its lifecycle and the `pitbox activate <name>` command, a non-portable Skill reports its `runtime_scope`, and a non-Skill artifact says so instead of all three sharing one message.

- `doctor` reports Node, Git and the pinned installer once instead of twice, and lists agents you have not installed on a single line.

- Reuse workspace records and validation within selected-removal previews, avoiding a full workspace reload for every selected Skill. Execution retains fresh per-Skill source and installation checks, existing locks, and partial-failure receipts.

- Reuse the locked edit preparation inventory to avoid redundant workspace scans while preserving full hashing, fresh pre-write identity and bundle checks, and unchanged registry refresh.

- Reuse the prepared proposal only within the same held approval write lock, avoiding a redundant workspace scan and candidate preparation. Recheck the selected source, manifest and links before writing; external changes leave the request pending without overwriting files. Candidate cleanup also runs on approval refusals and write errors.

- Keep explicit single-Skill `sync --yes --target` under the existing installation and workspace locks from its first read through checked copy, closing an internal release/reacquire gap while preserving stale-plan refusal and unlocked human prompts.

- Read-only workspace access removes its temporary empty lock directories while preserving existing directories, concurrent locks and new content.

- Keep the CLI search command identity in error envelopes so MCP search preserves retryable workspace-lock errors and their guidance while continuing to refuse malformed responses.

- Generated review/apply commands quote ordinary Windows paths, spaces, apostrophes and Unicode for PowerShell, cmd.exe and Git Bash. Actual shell execution checks exact arguments and stale-plan refusal. On Windows, complex arguments that cannot be quoted portably now produce an explicit command-generation refusal without applying or prompting; JSON previews and caller-controlled argument-array application remain available and tested, including stale-plan rejection and unchanged source/neighbor files. POSIX retains Bash-compatible literal quoting.

- Test and publish the same hashed release tarball, preventing an unchecked second UI build during publication.
- Permit only exact approved product author fields and the exact license copyright line during export and package leak checks; matching private terms elsewhere still block output, without leaving a partial export.

- Protect workspace inventory and live MCP reads during canonical directory replacement; report retryable busy/stale reads instead of incomplete inventories or raw missing-file errors. Local edits read under the action lock, and single-Skill sync rechecks its preview under that lock before copying.
- Keep recovery-lock refusals actionable and distinguish lock-access failures from another active writer; failed acquisition leaves workspace content unchanged.
- Invalid governed Skills show repair guidance in Compare and CLI diff instead of being treated as ungoverned copies to adopt.

- Unchanged Pack updates explain that members and description match, with no apply command, Pack rewrite or operation receipt; member order alone is ignored.

- Preserve original GitHub Skill names, folders and selected branches across local renames; batch updates compare and apply under the governed name, with an explicit source-mapping repair for legacy imports.

- Resolve identical selected source copies before intake and rename; refuse differing copies with explicit folder-selection guidance.

- Require non-empty SKILL.md descriptions on ingest and every adoption form, using the proposal validator; warn about missing descriptions in existing workspaces without invalidating them.

- Open Compare immediately with a loading state and audit only the selected Skill; page views and diffs preserve the global audit snapshot.

- Ingest text previews have tested, runnable confirmation commands; replacement reviews end with one confirmation line and show each skip reason once.

- Use consistent text previews for Pack changes/export, registry rebuilds, every adoption form and single/batch updates: warnings and differences precede one final runnable `Next:`, successful previews exit 0, and already-absent removals offer no redundant apply. Oversized multi-Skill imports suggest `--skill <name>` or a folder URL.
- Reject proposal frontmatter with missing, blank or non-string descriptions at queue and approval; distinguish bounded YAML syntax diagnostics from name mismatches without spending quota.
- Preserve successful source writes when derived projections fail; include recovery warnings in every JSON receipt, including batches, and report only actually written projection files.

### Release overview


#### Security

- Known upstream advisory: the `skills` installer (pinned 1.7.4, run by `sync`) depends on `tar` 7.x with advisories fixed only in `tar` 8. Pitbox passes local folders, so the affected archive extraction is not used. See SECURITY.md.
- UI dev tooling: node-forge pinned to 1.4.3 (four advisories); remaining deepmerge advisory has no upstream fix and only affects the build.

- Share diagnostic redaction across the CLI, the local UI and MCP. CLI recovery keeps useful local paths while masking credentials and untrusted input. The UI keeps paths in review fields and tooltips. MCP omits machine paths and the hostname from drift reports and uses opaque copy IDs.

#### Added

- Include third-party licence notices for the code bundled with the local UI.
- Verify the exported product before release with `npm run test:export`. The check scans the export and runs its tests from the standalone tree.

**CLI**

- Create a workspace with `init`; bring in Skills from installed copies with `adopt`, or from GitHub, skills.sh, folders and archives with `add` and `ingest-from`.
- Try a Skill in one project first: `project install` copies reviewed Skills or a whole Source from the workspace into the project's `.claude/skills` or `.agents/skills`; `project status` and `project remove` check and delete project copies.
- Add and adopt Skills into Inbox for review. Activate selected Skills with `activate <name...>` or an entire Source with `activate --source <id>`. Turn a Skill Off to remove its verified agent copies while retaining the source. Reactivate it before reviewing another install. Install into Claude Code, Codex, Grok Build, OpenCode and Pi.
- Search the registry, edit descriptions and text files, manage tags, and inspect overlapping triggers or duplicate Skills. Updated dates and actor labels record content changes; lifecycle and installation actions appear in the operations log.
- Run `doctor` for setup checks, registry freshness, target access and recovery hints. See the effective settings and which layer supplies them with `settings show --effective`. Preview settings changes before applying them.
- Track declared authorship, verified upstream ownership, source revision and dates, and the reviewed content fingerprint on intake. Source updates refresh provenance while preserving the original import date.
- Use structured error codes, reasons and recovery hints in CLI JSON, MCP and the local UI. Read per-item results for activation, intake, update, sync and removal, including completed items in a partial result.

**Safety**

- Refuse a workspace write immediately if another action holds the workspace lock. The message gives its age, command when known, and retry guidance; abandoned locks recover after five minutes.
- Explain skipped installs and replacement files and backups in text previews; name batch Skills, omit empty request fields, and show apply guidance only before an applicable change. Stale references name the fresh preview command.

- Review write plans before confirming: every write command prints its plan and the exact command that applies it, and the generated registry stays current after each change. Risky operations require the matching `--expect PLAN_REF`; changed inputs require a fresh preview.
- Scan Skills on ingest, adopt, update and before sync, with findings by file and line. Review and explicitly accept High findings for the exact bytes of an Inbox import with `--accept-findings`. Activation and installation block unaccepted High findings. Batch updates report blocked Skills alongside eligible updates and support a reviewed `--allow-findings` reason on check and apply. Scans flag patterns for human review.
- Bind reviewed adoption and update plans to their source inputs, and install plans to the reviewed content and destination. A changed input or destination requires a fresh preview. Source URLs omit queries and fragments. URLs with embedded credentials are refused.
- Back up copied installations before replacement or update; restore them after a failed external installation. Receipts list backups; retention keeps the latest three per Skill and target plus all backups younger than fourteen days.
- Audit per-target drift, older copies, unversioned differences, external edits, invalid folders and broken links. Compare bounded file differences before choosing which copy to keep. Linked folders are aliases, not additional copies.
- Keep local preferences, requests and logs private. Pack exports omit workspace manifests and actor labels. Local operations work offline; remote imports, source checks and installer downloads need network.

**Agents and MCP**

- Follow the agent guide for registry discovery and reviewed installation requests. The public roadmap distinguishes shipped capabilities from planned work.
- Connect agents to eight local tools through the stdio Model Context Protocol (MCP), including registry search, Skill detail, drift reports and Pack listings. Search includes Inbox Skills, declares source origin and distinguishes same-name copies by opaque ID. Skill detail reads the canonical workspace entry. Drift reports read the audit snapshot.
- Use `lifecycle_request` with `action: "sync"` for a named Skill or `action: "install-source"` for a GitHub repository. A named Skill installation needs a separate reviewed sync after approval. Retired tool names return migration guidance.
- Disable Pitbox calls and reminders for a trusted `PITBOX_PROJECT` binding, or silence reminders alone. See [project opt-out](docs/site/how-to/turn-pitbox-off-for-one-project.md) and [how Pitbox works with agents](docs/site/guide/how-pitbox-works-with-agents.md).
- Review agent proposals and lifecycle or installation requests in an owner-controlled queue. Proposal approval applies reviewed files, validates against the current registry baseline and keeps the version for identical content; material changes receive a patch bump. `install-source` approval runs the reviewed repository installation. Other lifecycle approvals return a separate action. Denials can include an owner reason. Agents can check decisions and completion with `request_status`.
- Preview MCP connections for Claude Code, Codex and OpenCode. Claude Code uses its user-scope CLI by default; project configuration is explicit.

**Plugins**

- Claude Code and Codex plugins provide registry reminders, the operator Skill and MCP access through native marketplaces.
- Pi and OpenCode extensions offer local search and detail tools. A portable Hermes plugin provides an explicitly enabled registry reminder and local MCP access. See the [plugin guide](docs/site/how-to/install-plugins.md).

**Local UI**

- Show Version by default in Skills, disable workspace actions while required data is unavailable, and name each action in its result dialog.
- Browse, search and filter Skills, read Markdown safely, inspect files and scans, and review edits and tag changes in an optional local browser UI.
- Manage Skills and Packs across agents in one matrix, review exact changes, and retain per-item receipts. Fresh audit snapshots make the dialog quick to reopen; Refresh installed copies checks current folders on demand. Every write still re-checks current state.
- Compare installed copies with clear target labels, including Codex legacy folders. Installation findings use shared coloured badges, icons and visible labels.
- Review Inbox proposals with file differences, scan findings, questions and an optional denial reason. Approved actions stay visible until completed; today's completed decisions sit in a collapsed Done list.
- Open **Review N Skills** for Inbox Skills grouped by Source, with search within each group. Review a whole Source or a subset and see the result for each Skill.
- Activate a whole Source from the Inbox, release the workspace lock when activation stops, and check saved per-Skill outcomes with `pitbox activate --status RUN_ID --json`.
- In **Bring installed Skills…**, compare copies, filter findings by Skill or severity, and leave out individual Skills. Review the risks before accepting High findings. Repeated excerpts show every file and line. The receipt links to Inbox, where activation is a separate action.
- Show declared author, verified owner, Bundle, recorded prefix and source date in Skills and the reader. See source folder details on demand.
- Check upstream sources with a visible waiting state. Inspect findings and backups, apply a matching update plan, and see completed and blocked Skills in the same result.
- Open **Connect agents** to check the local MCP server and find setup steps. The dialog distinguishes an interrupted check from a server-reported block. The app and guides use consistent Agent wording.
- Show the inventory and installation data together after loading. Empty results offer filter recovery, and receipts remain visible while the inventory refreshes.
- Keep workspace views usable when a read fails. Show the recovery step and code with Retry, including for a legacy layout. Keep the previous complete import catalog visible during background refreshes.

**Packs**

- Curate private member lists with revision checks and reviewed create, update and delete actions.
- Export an audited Skill repository with pinned external references, a Claude Code marketplace and drift checks. Publish it privately on GitHub or explicitly choose public. Pitbox resolves pinned external references during intake. The upstream installer and marketplace install the copied Skills.

#### Known limitations

- Pitbox v0.1 is not manually tested on macOS; the CI configuration includes macOS tests.
- Scanning does not measure whether a Skill improves an agent's results. Skill Lab is outside the v0.1 npm package.
- Manage in agents may show a snapshot up to five minutes old; refresh it to inspect external changes. Missing or stale snapshots require a full audit.
- The UI supports High acceptance during Inbox import. For a batch update override, use `update --all --allow-findings` from the CLI. Host-side removal of Pitbox tools from an agent's catalog is outside v0.1.
