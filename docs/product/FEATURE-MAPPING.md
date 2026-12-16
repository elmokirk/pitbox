# Feature Mapping

Where every Pitbox capability lives: each CLI route, MCP tool and UI view on one page, so you can find the right surface for a feature.

**Coverage:** 55 CLI routes mapped: Backend 55 ✅ / 0 ✕ · Frontend 31 ✅ / 24 ✕. These are route-level availability counts, not release, security or behavioral-quality certification. Formula: per column of the [Feature map](#feature-map-cli-routes) table, count feature rows whose Backend resp. Frontend cell starts with ✅ or ✕; bold section rows carry no glyph and are excluded.

## Feature map (CLI routes)

| Feature | How it works | Backend (CLI) | Frontend |
|---|---|---|---|
| **Registry & Discovery** | | | |
| Local browser UI | Start the built server on loopback, using this workspace. | ✅ `pitbox ui --no-open` | ✅ Registry at the printed local URL |
| Version check | CLI build and version info. | ✅ `pitbox version` | ✕ (CLI-only by design) |
| Workspace init | Create a new Git-versioned workspace with the example Skill; default ~/pitbox; never touches a harness. | ✅ `pitbox init [path] --adopt all\|none` | ✕ (CLI-only by design) |
| Security scan | Static per-Skill findings, private hash receipts and rescan after edits. Activation and installation block unaccepted High findings. Strict sync also blocks stale receipts. | ✅ `pitbox scan your-skill` or `pitbox scan --all` | ✕ (CLI-only; scan data also travels in existing plans) |
| Workspace validate | Structural validation of the registry. | ✅ `pitbox validate` | ✕ (CLI-only by design) |
| Status overview | Governed skills with their versions. | ✅ `pitbox status` | ✕ (CLI-only by design) |
| Inbox | Staged Skills grouped by Source with High and Medium counts, pending agent requests, and the next command for each row; read-only. | ✅ `pitbox inbox` (`--brief` for counts, `--json`) | ✅ Inbox view (pages/index.vue) with staged Sources and Agent requests |
| Doctor | Read-only health checks with fix hints: workspace, registry freshness, five target folders, bounded MCP stdio handshake, UI build, machine-local ignore coverage, backup/log size and private Packs; Node 22.20+ failure, ignored link setting and active/ignored installer override warnings. | ✅ `pitbox doctor` | ✕ (CLI-only by design) |
| Search | BM25 lexical search over names, descriptions, labels and Bundle names. | ✅ `pitbox search <query> --k 5` | ✅ SkillFilters (pages/index.vue) |
| Metadata sync | Refresh registry metadata from skill.yaml files. | ✅ `pitbox metadata-sync --all` | ✕ (CLI-only by design) |
| Registry build | Rebuild the full registry projection. | ✅ `pitbox registry build` | ✕ (no standalone control; inventory reads may regenerate a projection when missing or explicitly refreshed) |
| Registry check | Consistency check of registry versus disk. | ✅ `pitbox registry check` | ✕ (CLI-only by design) |
| Registry report | Full registry inventory, joined to audit modes before filtering/pagination. | ✅ `pitbox registry report --all` | ✅ SkillTable, column chooser and install-mode filters; provenance table columns (Declared author, Verified owner, Bundle, Prefix, Source date) and Skill reader fields (Declared author, Verified owner, Bundle, Prefix, Source date, Source link, origin badge, upstream-folder tooltip) (app/pages/index.vue) |
| Skill bundle files | Canonical bounded file listing, including references/assets/scripts; links blocked, truncation explicit. | ✅ `pitbox skill-files your-skill --json` | ✅ SkillReaderDialog → SkillBundleViewer folder tree |
| Skill file preview | Bounded bundle-relative read; Markdown/text or recognized local images, no execution or link escape. | ✅ `pitbox skill-file your-skill --file references/guide.md --json` | ✅ SkillBundleViewer right preview; shared modal/permalink reader |
| Edit Skill | Review text edits, scan and patch version; lifecycle unchanged. | ✅ `pitbox edit your-skill --file references/guide.md --content-file <file>` or `--description <text>` | ✅ SkillTextEditor with reviewed save and installed-target rollout |
| **Lifecycle & Sync** | | | |
| Install one skill | Copy or link a registry skill into one harness. | ✅ `pitbox sync your-skill --target claude-code` (also `agents`, `pi`, `opencode`, `cursor`; `--replace-divergent --expect`) | ✅ InstallTargetsDialog (pages/index.vue) |
| Batch sync | Install selected skills into selected harnesses, resumable in CLI. | ✅ `pitbox sync-all --skills your-skill,your-helper --target claude-code,codex` | ✅ ActionMenu → InstallTargetsDialog → ActionPlanDialog (app/pages/index.vue); resume is CLI-only |
| Deactivate one | Review-based global deactivation of one skill. | ✅ `pitbox deactivate your-skill` | ✅ Skill detail deactivate action (pages/skills/[name].vue) |
| Deactivate selected | Batch deactivation with review; --harness also removes staged or turned-off copies without changing lifecycle. | ✅ `pitbox deactivate-selected --skills your-skill,your-helper [--harness pi,opencode]` | ✅ ActionMenu → ActionPlanDialog (app/pages/index.vue) |
| Remove from workspace | One reviewed plan uninstalls managed copies, deletes the workspace folder, updates Packs and refreshes the registry; also for a whole Source. | ✅ `pitbox remove your-skill` / `pitbox remove --source owner/repo` | ✅ Row menu, Skill detail and ActionMenu → ActionPlanDialog (utils/skillRowMenu.ts, SkillReaderContent.vue, utils/actionCatalog.ts) |
| Restore a backup | Put a backup that a destructive command printed back at its original path; other content there is refused unless `--replace`, which saves it first; a backup that fails its integrity check is refused. | ✅ `pitbox restore <backup>` (`--replace` to save and replace other content) | ✕ (CLI-only; the printed restore step is the command) |
| Project install | Copy reviewed Active Skills or a whole Source from the workspace into the current project (`.claude/skills`, `.agents/skills`), without `skill.yaml`; differing copies only with `--replace` and a backup. | ✅ `pitbox project install your-skill` / `pitbox project install --source owner/repo` | ✕ (CLI and operator Skill; UI later) |
| Project status | Read-only check of the project Skill folders: current, differs, not-in-pitbox or invalid, with the next command. | ✅ `pitbox project status` | ✕ (CLI-only for now) |
| Project remove | Delete project copies that match the workspace Skill exactly, including every file; differing copies only with `--force` and a backup. The workspace Skill stays. | ✅ `pitbox project remove your-skill` | ✕ (CLI-only for now) |
| Activate | Review one Skill, a selection or every Inbox Skill of one Source. Keep an item receipt for batch activation, including Skills that were not run if the batch stopped. | ✅ `pitbox activate your-skill your-helper` or `pitbox activate --source owner/repo`. Use `pitbox activate --clean-inbox` to review Inbox roots without unapproved High findings. Read a saved result with `pitbox activate --status RUN_ID`. | ✅ Inbox → Review N Skills opens the Source-grouped review with every Inbox Skill preselected (pages/index.vue, utils/sourceKey.ts); it activates the selected names and hands exactly the activated Skills to Install in agents. Longer batches retrieve status through `/api/actions/activation-status`. Closing the receipt after removing a Source moves focus to a remaining Source or Back to Inbox. Single activation is also available in Skill detail. |
| Adopt | Adopt an outside installation into the registry. | ✅ `pitbox adopt your-skill` or `pitbox adopt --all --catalog` / `--sources` | ✅ Import page from Skills inventory/first run and Installations → Not in workspace → Bring installed Skills… (full catalog): whole units, explicit sources, audited comparison, finding filters, exclusions, and one Inbox confirmation; AuditMatrix single adopt (pages/audit.vue) |
| Update | Check and apply source updates, single or all; keep lifecycle and rescan. | ✅ `pitbox update --all` or `pitbox update your-skill --from <installed-copy> --no-sync` | ✅ Skills: UpdateCheckDialog checks and applies a reviewed batch; Resolve: Keep this installed version (app/pages/audit/[name].vue) |
| Harness sync | Align harness installations with the registry. | ✅ `pitbox harness sync --align` | ✕ (CLI-only by design) |
| Pack repository export | Generate audited standalone Skills and marketplace files; preview lists each member as copied or referenced; compare with --check. | ✅ `pitbox pack export <name> --repo <owner>/<name> [--out <dir>]` | ✅ PackNextSteps → Export → ActionPlanDialog (managed folder) |
| Pack publish | Publish a Pack as its own repository through `gh`: private by default, `--public` explicit; plan bound to tree hash, host, repository and visibility. | ✅ `pitbox pack publish <name> --repo <owner>/<name> [--public]` | ✅ PackNextSteps → Publish to GitHub (Private preselected) → ActionPlanDialog with the repository URL |
| **Ingest & Intake** | | | |
| Quick add | Same ingest plan for repository or selected Skill. | ✅ `pitbox add <owner>/<repo>[/<skill>] [--skill <name>]` | ✕ (CLI-only alias) |
| Ingest from source | Stage a GitHub or skills.sh URL, folder, ZIP or .skill file for review. A mixed intake keeps eligible Skills confirmable alongside per-item scan-limit and invalid-name refusals. | ✅ `pitbox ingest-from <source>` | ✅ SourceIntake (pages/ingest.vue) |
| **Packs** | | | |
| Pack list | List private packs. | ✅ `pitbox pack list` | ✅ PacksWorkspace (pages/packs/index.vue) |
| Pack show | Pack members and description. | ✅ `pitbox pack show your-pack` | ✅ PackEditor (pages/packs/index.vue) |
| Pack create | Create a membership-only pack; repository/prefix notes are not repository export. | ✅ `pitbox pack create your-pack --members your-skill,your-helper` | ✅ Selection/row ActionMenu → PackWizard, or PacksWorkspace → PackEditor → reviewed plan |
| Pack update | Change pack members or description. | ✅ `pitbox pack update your-pack --members your-skill` | ✅ PackEditor (pages/packs/index.vue) |
| Pack delete | Remove a pack. | ✅ `pitbox pack delete your-pack` | ✅ PackEditor (pages/packs/index.vue) |
| Compare copies | Read-only file statuses, line counts, mtimes and bounded unified hunks. | ✅ `pitbox diff your-skill --target agents` or `--path <folder>` | ✕ (CLI-only; shared comparison for requests) |
| **Audits & Reports** | | | |
| Harness audit | Physical storage groups, additional readers, legacy move hints and per-harness drift: behind, ahead, content, broken, renamed-away. | ✅ `pitbox harness audit`; `--skill <name>` reads only that Skill without snapshot writes | ✅ AuditMatrix (pages/audit.vue) |
| Trigger audit | Find overlapping descriptions and triggers. | ✅ `pitbox trigger-audit --top 5` | ✅ TriggerOverlap (pages/skills/[name].vue) |
| Duplicate audit | Exact-duplicate skill candidates, read-only. | ✅ `pitbox duplicate-audit` | ✅ DuplicateAudit (pages/index.vue) |
| Ops log | Append-only operations log. | ✅ `pitbox ops log` | ✕ (CLI-only by design) |
| Operation detail | Read the saved JSON envelope by operation ID. | ✅ `pitbox ops show` | ✕ (CLI-only by design) |
| Ops clear | Clear the operations log. | ✅ `pitbox ops clear` | ✕ (CLI-only by design) |
| **Provenance & Export** | | | |
| Provenance list | Filterable provenance rows, including untagged. | ✅ `pitbox provenance list --untagged` | ✕ (CLI-only by design) |
| Provenance set | Record origin, handle, labels, layer and reviewed publication eligibility for a Skill or Bundle. | ✅ `pitbox provenance set your-skill --origin github --handle your-handle` | ✕ (CLI-only by design) |
| **Settings** | | | |
| Settings show | Print effective settings. | ✅ `pitbox settings show` | ✕ (CLI-only by design) |
| Settings set | Change a settings key. | ✅ `pitbox settings set <key> <value>` | ✕ (CLI-only by design) |
| **Bundles** | | | |
| **Connect & Agents** | | | |
| Requests list | Approval queue filed by agents. | ✅ `pitbox requests list` | ✅ RequestQueue (pages/ingest.vue) |
| Request detail | One request with its questions and answers. | ✅ `pitbox requests show <id> --diff` | ✅ RequestQueue (pages/ingest.vue) |
| Approve request | Apply proposal files after scan review; an `install-source` approval runs the reviewed install plan (`--accept-findings` for its High findings); lifecycle and sync approvals show the plan and apply it in one step. --allow-findings records an override. | ✅ `pitbox requests approve <id> --answers <list>` | ✅ RequestQueue decide via plan/execute (pages/ingest.vue) |
| Deny request | Deny a request with a reason. | ✅ `pitbox requests deny <id> --reason <text>` | ✅ RequestQueue decide via plan/execute (pages/ingest.vue) |
| Dedupe requests | Collapse duplicate pending requests. | ✅ `pitbox requests dedupe` | ✕ (CLI-only by design) |
| Connection setup | Local preview then explicit CLI apply; rejects conflicting/linked configs, backs up and atomically writes. No prior-preview token binding. | ✅ `pitbox connect codex --json` | ✅ AgentConnectDialog provides local command, prompt and placeholder JSON/TOML, plus collapsed Hermes/remote guides and a locally resolved generic stdio config; apply is CLI-only |

## Agent access (MCP)

| Feature | How it works | Backend (MCP) | Frontend |
|---|---|---|---|
| Registry status for agents | Read live workspace and installation inventory in memory without writes; source live, stale false. | `registry_status` | ✕ (UI reads the same data via its own registry API) |
| Pack listing for agents | Read-only workspace Pack definitions through the CLI. | `pack_list` | ✕ (export and publish run in the CLI and UI behind their own plans) |
| Registry search for agents | BM25 lexical ranking, top-K, no auto-install. | `registry_search` | ✕ (UI search is a separate API path) |
| Skill detail for agents | Live registry entry plus first 4000 SKILL.md characters; refuses files over 1 MiB, never writes projections. | `skill_detail` | ✕ (UI mirrors this via its own skill-detail API) |
| Request follow-up for agents | Read pending, approved, denied or expired status by ID, owner and request reasons, derived completion and next step; approval applies lifecycle and sync requests in one step. | `request_status` | ✕ (UI reads requests through its own API) |
| Propose a skill | File a candidate draft into the approval queue; the agent names itself, no registration step. | `propose_skill` | ✅ Inbox (RequestQueue.vue) |
| Request a lifecycle change | Queue activate, deactivate, sync, unsync or remove; `requests approve` applies it. Use `action: "sync"` to request installation into named targets, or `install-source` with `source: owner/repo` for a published Pack or a whole Source. | `lifecycle_request` | ✅ Inbox (RequestQueue.vue) |
| Drift report | Read the cached harness audit without writes; includes stale and CLI refresh hints. | `drift_report` | ✕ (UI audit view refreshes the same projection) |

## Frontend-only features

| Feature | How it works | Backend | Frontend |
|---|---|---|---|
| Connect assistant and probe | Per-client MCP configuration guidance plus a bounded server-side probe. | ✕ (probe drives the MCP server script directly) | ✅ AgentConnectDialog (components/agents/AgentConnectDialog.vue) |
| Upload staging | Stage a ZIP or .skill file for review; staging only, no install. | ✕ (staging only - the file lands in the raw intake folder; the import itself runs via pitbox ingest-from) | ✅ SourceIntake (components/inbox/SourceIntake.vue) |
| Safe Markdown reader | Render SKILL.md headings, lists and code; raw HTML and images stay inert. | ✕ (the server reads SKILL.md directly; no CLI route) | ✅ SkillMarkdown (components/skills/SkillMarkdown.vue) |

## Import installed Skills

**Bring installed Skills…** opens the searchable import table. Resolve differing copies where needed. Installed files stay untouched. Choose **Review selected Skills** to see the confirmation. Open **Review findings**, filter by Skill or severity, and use the remaining count to show more findings. Select **Leave out** to remove a whole Skill from the selection. **Accept High findings** adds the reviewed Skills to the Inbox and records acceptance for those bytes. Activation is a separate action. The result offers **View Inbox** and **Import more**. If a copy changes during review, choose **Reload catalog** and review it again. See [Import review](../site/reference/adoption-selection.md#review-findings-before-adding-to-inbox).

## Selection actions and current limits

`app/utils/actionCatalog.ts` is the single action registry. Both the selection toolbar and row menus use `components/skills/ActionMenu.vue`: icons, bold titles, descriptions, capabilities and disabled reasons. Current actions are Pack creation, installation and global deactivation. Row menus additionally retain read/select/activation/tool removal.

Only `pack publish` creates a repository, after a reviewed plan. Packs do not prefix source files or grant team rights. Registry inventory does not automatically adopt every harness-only copy; ungoverned copies remain in Installations for explicit adoption.

## How to wire a new CLI feature

1. **API route:** add a handler under `ui/server/api/` that calls the CLI with `--json` through the shared runner, and allowlist the new command there first.
2. **shared/types:** extend `ui/shared/types/pitbox.ts` with the response and intent types; browser payloads stay projections, never raw CLI output.
3. **Composable:** wrap fetch plus optimistic refresh in `ui/app/composables/`; every write goes through the plan/preview and execute flow.
4. **View:** surface it in a page or component under `ui/app/` - writes are previewed and confirmed, never fired blind.
5. **Update this file + drift test:** add the row here and make `tests/feature-mapping.test.mjs` pass - it fails whenever a route exists in the CLI route table but not in this file.

## Related

- [Layer Contract](LAYER-CONTRACT.md) - L1 product versus L2 instance rules that keep this page public-safe.
- [Commands](../site/reference/commands.md) - JSON contracts and safe-Git behavior behind the routes above.

Workspace discovery uses `PITBOX_ROOT` (must be a workspace marked `product: pitbox` in `registry/skills.yaml`; invalid overrides fail), otherwise an upward marker search, then marked `~/pitbox`.
