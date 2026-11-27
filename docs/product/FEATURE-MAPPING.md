# Feature Mapping

Where every Pitbox capability lives: each CLI route, MCP tool and UI view on one page, so you can find the right surface for a feature.

**Coverage:** 49 CLI routes mapped: Backend 49 ✅ / 0 ✕ · Frontend 27 ✅ / 22 ✕. These are route-level availability counts, not release, security or behavioral-quality certification. Formula: per column of the [Feature map](#feature-map-cli-routes) table, count feature rows whose Backend resp. Frontend cell starts with ✅ or ✕; bold section rows carry no glyph and are excluded.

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
| Doctor | Read-only health checks with fix hints: workspace, registry freshness, six target folders, bounded MCP stdio handshake, UI build, machine-local ignore coverage, backup/log size and private Packs; Node 22.20+ failure, ignored link setting and active/ignored installer override warnings. | ✅ `pitbox doctor` | ✕ (CLI-only by design) |
| Search | BM25 lexical search over names, descriptions, labels, libraries. | ✅ `pitbox search <query> --k 5` | ✅ SkillFilters (pages/index.vue) |
| Metadata sync | Refresh registry metadata from skill.yaml files. | ✅ `pitbox metadata-sync --all` | ✕ (CLI-only by design) |
| Registry build | Rebuild the full registry projection. | ✅ `pitbox registry build --with-libraries` | ✕ (no standalone control; inventory reads may regenerate a projection when missing or explicitly refreshed) |
| Registry check | Consistency check of registry versus disk. | ✅ `pitbox registry check` | ✕ (CLI-only by design) |
| Registry report | Full registry inventory, joined to audit modes before filtering/pagination. | ✅ `pitbox registry report --all` | ✅ SkillTable, column chooser and install-mode filters; provenance table columns (Declared author, Verified owner, Library, Prefix, Source date) and Skill reader fields (Declared author, Verified owner, Library, Prefix, Source date, Source link, origin badge, upstream-folder tooltip) (app/pages/index.vue) |
| Skill bundle files | Canonical bounded file listing, including references/assets/scripts; links blocked, truncation explicit. | ✅ `pitbox skill-files your-skill --json` | ✅ SkillReaderDialog → SkillBundleViewer folder tree |
| Skill file preview | Bounded bundle-relative read; Markdown/text or recognized local images, no execution or link escape. | ✅ `pitbox skill-file your-skill --file references/guide.md --json` | ✅ SkillBundleViewer right preview; shared modal/permalink reader |
| Edit Skill | Review text edits, scan and patch version; lifecycle unchanged. | ✅ `pitbox edit your-skill --file references/guide.md --content-file <file>` or `--description <text>` | ✅ SkillTextEditor with reviewed save and installed-target rollout |
| **Lifecycle & Sync** | | | |
| Install one skill | Copy or link a registry skill into one harness. | ✅ `pitbox sync your-skill --target claude-code` (also `agents`, `pi`, `opencode`, `cursor`, `github-copilot`; `--replace-divergent --expect`) | ✅ InstallTargetsDialog (pages/index.vue) |
| Batch sync | Install selected skills into selected harnesses, resumable in CLI. | ✅ `pitbox sync-all --skills your-skill,your-helper --target claude-code,codex` | ✅ ActionMenu → InstallTargetsDialog → ActionPlanDialog (app/pages/index.vue); resume is CLI-only |
| Deactivate one | Review-based global deactivation of one skill. | ✅ `pitbox deactivate your-skill` | ✅ Skill detail deactivate action (pages/skills/[name].vue) |
| Deactivate selected | Batch deactivation with review; --harness also removes staged or turned-off copies without changing lifecycle. | ✅ `pitbox deactivate-selected --skills your-skill,your-helper [--harness pi,opencode]` | ✅ ActionMenu → ActionPlanDialog (app/pages/index.vue) |
| Activate | Promote an inbox candidate to active, or reactivate a deactivated bundle in place. | ✅ `pitbox activate your-skill` | ✅ SourceIntake + skill detail (pages/ingest.vue, pages/skills/[name].vue) |
| Adopt | Adopt an outside installation into the registry. | ✅ `pitbox adopt your-skill` or `pitbox adopt --all --catalog` / `--sources` | ✅ Import page from Skills inventory/first run and Installations → Not in workspace → Bring installed Skills… (full catalog): whole units, explicit sources, audited comparison, finding filters, exclusions, and one Inbox confirmation; AuditMatrix single adopt (pages/audit.vue) |
| Update | Check and apply source updates, single or all; keep lifecycle and rescan. | ✅ `pitbox update --all` or `pitbox update your-skill --from <installed-copy> --no-sync` | ✅ Skills: UpdateCheckDialog checks and applies a reviewed batch; Resolve: Keep this installed version (app/pages/audit/[name].vue) |
| Harness sync | Align harness installations with the registry. | ✅ `pitbox harness sync --align` | ✕ (CLI-only by design) |
| Pack repository export | Generate audited standalone Skills and marketplace files, compare with --check. | ✅ `pitbox pack export <name> --repo <owner>/<name> --out <dir>` | ✕ (CLI-only by design) |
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
| Ops clear | Clear the operations log. | ✅ `pitbox ops clear` | ✕ (CLI-only by design) |
| **Provenance & Export** | | | |
| Provenance list | Filterable provenance rows, including untagged. | ✅ `pitbox provenance list --untagged` | ✕ (CLI-only by design) |
| Provenance set | Record origin, handle, labels, layer and reviewed publication eligibility for a skill or library. | ✅ `pitbox provenance set your-skill --origin github --handle your-handle` | ✕ (CLI-only by design) |
| **Settings** | | | |
| Settings show | Print effective settings. | ✅ `pitbox settings show` | ✕ (CLI-only by design) |
| Settings set | Change a settings key. | ✅ `pitbox settings set <key> <value>` | ✕ (CLI-only by design) |
| **Libraries** | | | |
| Library list | List installed skill libraries. | ✅ `pitbox library list` | ✕ (CLI-only by design) |
| Library install | Install a library bundle and report verified destinations. | ✅ `pitbox library install your-library` | ✕ (CLI-only by design) |
| **Connect & Agents** | | | |
| Requests list | Human-approval queue filed by agents. | ✅ `pitbox requests list` | ✅ RequestQueue (pages/ingest.vue) |
| Request detail | One request with its questions and answers. | ✅ `pitbox requests show <id> --diff` | ✅ RequestQueue (pages/ingest.vue) |
| Approve request | Apply proposal files after scan review; other kinds return a next command. --allow-findings records an override. | ✅ `pitbox requests approve <id> --answers <list>` | ✅ RequestQueue decide via plan/execute (pages/ingest.vue) |
| Deny request | Deny a request with a reason. | ✅ `pitbox requests deny <id> --reason <text>` | ✅ RequestQueue decide via plan/execute (pages/ingest.vue) |
| Dedupe requests | Collapse duplicate pending requests. | ✅ `pitbox requests dedupe` | ✕ (CLI-only by design) |
| Connection setup | Local preview then explicit CLI apply; rejects conflicting/linked configs, backs up and atomically writes. No prior-preview token binding. | ✅ `pitbox connect codex --json` | ✅ AgentConnectDialog provides local command, prompt and placeholder JSON/TOML, plus collapsed Hermes/remote guides and a locally resolved generic stdio config; apply is CLI-only |

## Agent access (MCP)

| Feature | How it works | Backend (MCP) | Frontend |
|---|---|---|---|
| Registry status for agents | Read live workspace and installation inventory in memory without writes; source live, stale false. | `registry_status` | ✕ (UI reads the same data via its own registry API) |
| Pack listing for agents | Read-only workspace Pack definitions through the CLI. | `pack_list` | ✕ (export stays CLI-only) |
| Registry search for agents | BM25 lexical ranking, top-K, no auto-install. | `registry_search` | ✕ (UI search is a separate API path) |
| Skill detail for agents | Live registry entry plus first 4000 SKILL.md characters; refuses files over 1 MiB, never writes projections. | `skill_detail` | ✕ (UI mirrors this via its own skill-detail API) |
| Request follow-up for agents | Read pending, approved, denied or expired status by ID, owner and request reasons, derived completion and next step; approval alone does not execute lifecycle or sync actions. | `request_status` | ✕ (UI reads requests through its own API) |
| Propose a skill | File a candidate draft into the human approval queue; the agent names itself, no registration step. | `propose_skill` | ✅ Inbox (RequestQueue.vue) |
| Request a lifecycle change | Queue activate, deactivate, sync or unsync for owner review. Use `action: "sync"` to request installation into named targets. | `lifecycle_request` | ✅ Inbox (RequestQueue.vue) |
| Drift report | Read the cached harness audit without writes; includes stale and CLI refresh hints. | `drift_report` | ✕ (UI audit view refreshes the same projection) |

## Frontend-only features

| Feature | How it works | Backend | Frontend |
|---|---|---|---|
| Connect assistant and probe | Per-client MCP configuration guidance plus a bounded server-side probe. | ✕ (probe drives the MCP server script directly) | ✅ AgentConnectDialog (components/agents/AgentConnectDialog.vue) |
| Upload staging | Stage a ZIP or .skill file for review; staging only, no install. | ✕ (staging only - the file lands in the raw intake folder; the import itself runs via pitbox ingest-from) | ✅ SourceIntake (components/inbox/SourceIntake.vue) |
| Safe Markdown reader | Render SKILL.md headings, lists and code; raw HTML and images stay inert. | ✕ (the server reads SKILL.md directly; no CLI route) | ✅ SkillMarkdown (components/skills/SkillMarkdown.vue) |

## Selection actions and current limits

`app/utils/actionCatalog.ts` is the single action registry. Both the selection toolbar and row menus use `components/skills/ActionMenu.vue`: icons, bold titles, descriptions, capabilities and disabled reasons. Current actions are Pack creation, installation and global deactivation. Row menus additionally retain read/select/activation/tool removal.

Packs do not create repositories, prefix source files or grant team rights. Registry inventory does not automatically adopt every harness-only copy; ungoverned copies remain in Installations for explicit adoption.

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
