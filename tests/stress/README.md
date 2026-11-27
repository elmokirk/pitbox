# Release stress scenarios

Run `npm run test:stress` from the checkout. No network, real installer, server or real HOME is needed. Each scenario runs the local CLI (and a short EOF-terminated MCP stdio session where listed). Files run sequentially with one worker; keep the complete run under ten minutes.

| Scenario | Feature | Commands | Data size | Budget | Status | Phase |
| --- | --- | --- | --- | --- | --- | --- |
| activate-library-20 | Inbox library activation | `activate --library fixture-library` preview and apply | 20 Inbox roots and 20 item receipts | none (report only) | baseline stress and J8 E2E | 54-05 |
| off-excluded-from-bulk-sync | Off eligibility | `deactivate --require-plan`, `sync-all --target pi` | 25 Skills, one Off | none (report only) | baseline stress and flows E2E | 54-01b |
| adopt-catalog-400 | Content classification | `adopt --all --catalog --json` | 400 units, 800 copies; 25% content conflicts, including 2,000-line files | 30 s including fixture; warn unless PITBOX_STRESS_ENFORCE=1 | `adopt-catalog.stress.mjs`; catalog E2E step | B1 |
| scan-display-400 | Finding display | `scan --all --json` | 400 Skills, mixed severities | 60 s; warn unless PITBOX_STRESS_ENFORCE=1 | `scan-display.stress.mjs` | C1 |
| adopt-selection-8 | Early conflict catalog and explicit selected adoption | `adopt --all --catalog`, `--sources` preview/apply, stale replay refusal, `validate`, `registry check` | 8 selected roots, one divergent alternate, one invalid unit, oversized root/member names and one registry-member collision; invalid source IDs stay null, valid neighbors preview/apply strictly and source/canonical hashes stay unchanged | none (report only); bounded small fixture | automated in `adopt-selection.stress.mjs`; two-unit E2E in `adopt-selection.e2e.mjs` | Owner feedback 2026-11-07 |
| diff-targets-12 | Explicit comparison targets | `diff --target` for all six install targets, each with a distinct copied file | 1 Skill, 2 rounds per target; workspace and installed bundle hashes unchanged | none (report only) | automated; install-then-diff also covered by `harness-matrix.e2e.mjs` | Final release hardening |
| add-install-recovery-5 | Final add/install recovery | Early failure before copy plus late NEW-target partial copy / missing reference / exit 1; ordinary sync preview reports conflict, its reviewed apply refuses without mutation; fresh `--replace-divergent` plan repairs with its own reference and a verified partial-copy backup | Exactly 5 cycles (2 early, then 3 late) beside 25 installed Skills; full input/canonical/installed bundle hashes (including references), all 25 neighboring bundles in every target retained | none (report only) | automated; shared with root `add-journey.test.mjs` and `add-recovery.e2e.mjs`, which each cover both cases | R1 |
| mixed-load-campaign | Concurrent CLI/MCP release acceptance | `npm run test:campaign` (separate configuration) | 500 Skills, four clients, seeds 53001/53002/53003, 180 s each; four proposals total | 900 s including setup/cleanup; hard limits in `campaign-budgets.json` | implemented; final-candidate execution required | release acceptance |
| pack-unchanged-25 | No-op Pack updates | `pack update` with repeated normalized fields | 25 no-op applies; Pack bytes, modification time and operation receipts unchanged | none (report only) | automated | P15a |
| renamed-source-update | Renamed source maintenance | GitHub import with local rewrite, `update --all --check` and reviewed apply | local Git mirror; one renamed Skill, unchanged then changed upstream | none (report only) | automated | P15a |
| provenance-intake-100 | Capture source provenance | Reviewed `ingest-from` of 100 source directories in one batch | 100 distinct digests, source-relative paths, names and scan fingerprints | none (report only) | automated | 54-07a |
| adopt-findings-25 | Reviewed findings acceptance | `adopt --all --catalog`, selected `adopt --accept-findings` preview and apply | 25 installed Skills, five High findings, 25 Inbox receipts and five approvals | none (report only) | `54-04-findings.stress.mjs` | 54-04 |
| source-copies-25 | Source selection | `add --skill copied-tool --rename selected-tool` preview + apply | 25 identical copies, 1,050 source files; one selected Inbox Skill written under `skills/inbox/` | none (report only) | automated | P15a |
| plugin-connect-20 | Native OpenCode plugin | `connect opencode --plugin` preview + apply | 20 repeated connects, isolated XDG directory | none (report only) | automated | P8b |
| compare-200 | Scoped Compare read | `harness audit --skill generated-0199 --json` | 200 Skills in six targets; selected/unrelated invalid manifests, snapshot unchanged | none (report only) | automated | P14c |
| audit-500x6 | Installation health | `harness audit --json` | 500 Skills copied into six targets | 8 s local | automated | P0/P2 |
| audit-1500x6 | Installation health at scale | `harness audit --json` | 1,500 Skills copied into six targets | 30 s local | automated | P2 |
| sync-100x3 | Batch install | `sync-all --target agents,claude-code,pi` preview + apply | 100 Skills, three targets; fake external installer; assert 300 successful item receipts | `budgets.json` | automated | P0, 54-03 |
| refresh-100-backups | Copy safety and retention | `sync-all --target pi` preview + apply | 100 older copies, four expired backups per Skill; keeps three, reports backup bytes | none (report only) | automated | P1 |
| text-selected-50 | Text write previews | selected sync and removal, apply exactly one final Next command; name 20 Skills plus remaining count, no Next after apply or already-absent removal | 50 Skills, Pi own folder | none (report only) | automated | P12b/P13a/P14a |
| adopt-50 | Onboarding | `adopt --all` preview + apply, `status` | 50 foreign Skills | `budgets.json` | automated | P0 |
| mcp-registry | Agent reads and reviewed sync requests | Eight stdio tools, live registry status, a ranked Skill with matching and divergent copies, five pending lifecycle sync requests and one quota refusal, with unchanged installation folders | 100 Skills | `budgets.json` | automated | P0, P10a, 53-01, 53-01b |
| settings-resolution-80 | Project opt-out | MCP `registry_status` over one stdio session | 80 calls alternating project enabled and disabled | none (report only) | `settings-resolution.stress.mjs` | 53-02 |
| scale-1500x6 | Scale report | `harness audit --json`, `registry report --json` | 1,500 Skills copied into six targets | none (report only) | automated | P0 |
| history-labels-500 | Change history | `provenance set --labels-map` preview + apply | 500 Skills | none (report only) | automated | P3 |
| history-two-writers | Lost-update prevention | two planned `writeManifest` calls | one Skill, stale second record | none (report only) | automated | P3 |
| history-concurrent-approve-edit-sync | Change history under concurrency | MCP proposal, concurrent CLI approval, UI-environment edit and sync; full winner replay hash, request/log/lock and installed-copy integrity on every outcome | one Skill, three processes; deterministic rename-gap and stale-preread companions in `tests/workspace-concurrency.test.mjs` | none (report only) | automated | P3, Gate B |
| harness-matrix-{target} | Release install compatibility | `sync`, `edit`, `deactivate-selected`, `deactivate`, `harness audit` | one bundled Skill ? six isolated targets; real pinned installer separate | none (report only) | automated in `test:e2e`; per-target JSONL | P7 |
| harness-matrix-pinned-installer | External installer compatibility | local `skills` 1.7.4, copy to Claude Code | one local Skill, no downloads | none (report only) | automated in `test:e2e`; skip only for blocked network requirement | P7 |
| registry-story | Central registry journey | ingest once, activate, CLI/MCP search, reviewed install/remove/reinstall, shared-folder preview | one synthetic nested bundle; independent Claude/Pi targets; complete canonical and installation hashes | 60 s test timeout | automated in `test:e2e` (`registry-story.e2e.mjs`) | Gate C |
| tags-2000 | Workspace tag suggestions | `registry report --json`, shared UI normalization/filter data | 2,000 distinct tags across 100 Skills | none (report only) | automated; UI rendering checked separately | P4 |

`fixture.mjs` generates isolated HOME/workspace trees, all six target folders, CRLF/LF files, NFC/NFD filenames, multi-file bundles, a file just below 1 MiB, foreign Skills and an invalid folder. Skill IDs remain ASCII kebab-case. Pass `workspaceParent` to put the workspace on a separate temporary root; the caller owns that parent. `tests/fixtures/isolated-cli.mjs` owns the CLI/MCP runner, network blocker and fake installer. Cleanup removes only fixture-owned paths.

Run the combined registry journey with `npm run test:e2e -- tests/e2e/registry-story.e2e.mjs`.
It uses real CLI/MCP subprocesses, the existing fake external installer for Claude,
and the production local copy path for Pi. Each MCP read starts a fresh initialized
server; installation reads use an explicitly refreshed audit snapshot. This proves
registry discovery and installation state, not that toggling erases a running
agent's context or that a real agent session has no loaded Skills. It is a bounded
E2E scenario, not a load benchmark, and does not emit stress timing JSONL.

Results append to ignored `results/YYYY-MM-DD.jsonl`: scenario, duration in milliseconds, effective budget, over-budget flag, pass/fail and error. Timings cover commands and assertions, excluding fixture construction and cleanup; Vitest's total duration includes both. Budgets are three times the recorded local baseline, except the measured P2 audit targets of 8 s and 30 s; CI uses four times those budgets. Exceeding a budget warns; `PITBOX_STRESS_ENFORCE=1 npm run test:stress` fails instead. Command/assertion failures always fail.

Baseline measured on Windows, Node 24.11.1, 2026-10-30 (other release checks running on the same machine): audit 20,152 ms; sync 44,744 ms; adopt 5,029 ms; MCP 1,136 ms. These are local observations, not cross-machine performance guarantees.

P2 profiling and remeasurement on the same machine (2026-10-30): audit 500 × 6 fell from 14,715 ms before this phase to 3,985 ms in the complete stress run (a separate optimized run measured 4,637 ms). A paired 1,500 × 6 run on the identical fixture measured 71,784 ms with the base audit and 25,679 ms after optimization; its legacy per-target `kind`, `drift` and `visible_to` JSON signatures were byte-identical. Added state/reason/version/count fields and intentionally corrected summary status are excluded from that comparison. The normal scale report also records `audit_duration_ms` separately from registry reporting.

A subsequent complete stress run overlapped the root test suite: audit measured 10,416 ms at 500 × 6 and 34,143 ms at 1,500 × 6, producing the expected warnings. Those loaded measurements remain in the JSONL evidence; budgets stay at 8 s / 30 s rather than being raised for concurrent machine load.

That loaded 1,500-Skill test exceeded its initial 120 s total test timeout (140 s including fixture creation/cleanup), despite completing its assertions. Both 1,500-Skill scenarios now use the existing scale report's 300 s wall allowance; command budgets and the complete suite's ten-minute limit remain unchanged.

The final run without concurrent root/UI checks measured 6,537 ms at 500 × 6 and 14,481 ms at 1,500 × 6, both within their command budgets.

CPU sampling identified file opens/reads, repeated directory resolution and YAML parsing as the main work. Audit now scans target folders once for both target and compatibility views, avoids unused mutation fingerprints, probes each resolved copy once, precomputes folder visibility and reuses already-read SKILL.md bytes. Normalization is cached only within that run, bounded to 2,048 entries of at most 16,384 characters each; every bundled file still participates in the hash. Unit tests compare cached and uncached digests, CRLF handling and bundled edits. Differing copies use the existing bounded comparison to report file counts; incomplete comparisons are marked.

When extending a CLI feature, add or extend a row here and its executable scenario, and add the corresponding E2E step. Measure again before deliberately changing budgets; never raise them just to hide a regression. Only the owner approves a CI/publication change.

## Separate mixed-load campaign

Run `npm run test:campaign` only after integrating the deterministic concurrency
fix into the frozen candidate. This does not change `test:stress` or its ten-minute
limit. The dedicated config and scenario live under `tests/stress/`; they are
included in the existing product test-tree export. No CI wiring is added.

The four clients share one offline `stressFixture` for all three seeds: initialized
MCP search/detail/status reader, persistent MCP proposer/request-status reader,
owner CLI approval/edit/deactivate/activate writer, and CLI sync/removal writer.
Installations use `isolatedCli`'s fake installer into an isolated Claude Code target.
Each round launches the four clients together, awaits every outcome and checks
integrity before the next round. Fixed seeds select unique edit payloads; read
methods rotate deterministically. Independent seeded reader pauses are 1?3 seconds
(no extra 2-second diagnostic delay). Each reader issues at least three steps and
continues while either writer is active, up to 24 steps. Each writer gets at most
eight attempts with the diagnostic's seeded 1?7-second bounded backoff; every
refusal requires a fresh preview. Writers start with readers, never after them.
The proposer reads request status; the dedicated reader covers search, detail and
registry status, avoiding duplicate heavy registry scans from the proposer.
Four proposals use the same `campaign-agent`
label and rate-limit ledger across the whole run; settings are never relaxed.
One obsolete-plan replay per successful edit deliberately tests a distinct refusal;
the 20-conflict minimum therefore still requires 20 successful edits. Subsequent
proposals are queued as soon as the prior approval is complete, not only at seed
boundaries; all four must finish approved. Busy/stale
outcomes, intentional stale-plan conflicts, rate limits and unexplained failures
have separate counters. No automatic campaign retry is configured.

Loaded reads and reviewed previews may return a classified busy/stale refusal;
unloaded reads and previews must succeed. Refused previews never trigger an apply.
Only successful reads contribute latency samples. The 200-read minimum counts
only successful loaded reads from the four real clients (reader, proposer, owner,
installer), after read-content checks pass. Unloaded reads, failed/refused reads
and observer integrity/status reads never contribute to `totals.reads`. Both writers
must have successful applies overlapping actual reader requests in every seed;
think time never counts as an operation interval. Structured
MCP tool errors retain their payload for classification; protocol errors, malformed
payloads and unexplained failures still fail. Four-way overlap is an intersection
of actual operation intervals from all four clients, not necessarily their first
requests. Obsolete-plan replay and full before/after bundle comparison run after
all four clients settle, so the observer cannot contend with the installer lock.
Final validate and registry checks run serially; both are attempted even if one fails.

Acceptance requires at least 200 reads, 40 write attempts, 20 successful changes,
20 intentional conflicts and five successful changes per writer. Actual operation
IDs and start/end timestamps must prove four-way overlap, not just `Promise.all`.
Every batch associates every outcome with full canonical bundle hashes, unchanged
unrelated files, committed content/version/actor, request decisions, complete or
absent installation, no orphan locks, live MCP readback, validation and registry
checks. Final validation/checks also run after failure. The separate deterministic
same-Skill race/recovery tests and real-agent integration remain mandatory; this
campaign does not substitute for them.

Cold MCP samples include process creation, initialize and its first tool request.
Warm requests reuse that initialized server after the first completed request.
CLI samples always include process launch. Read p95 uses nearest rank and requires
20 samples **per method, transport, temperature and load class**. Reported methods
are MCP `registry_search`, `skill_detail`, `registry_status`, warm `request_status`,
and CLI `search`. Observer checks at quiescence are excluded from latency samples.
There is no pooled percentile. Warm MCP p95 must be at most 5 s unloaded / 10 s
loaded; cold MCP and CLI read p95 must be at most 10 s in either load class. Every
operation has a 30 s deadline. All thresholds are hard regardless of
`PITBOX_STRESS_ENFORCE`. The 900 s total includes fixture setup and cleanup;
the driver stops admitting work before exhausting its cleanup reserve.

Append-only `results/campaign-<run-id>.jsonl` records source SHA, tracked dirty
status, Node/npm/Vitest versions, OS, installer identity, seeds, cache conditions,
request/operation IDs, timings, hash checkpoints and final counts. Filesystem and
Node compile caches are recorded as OS/default-managed, never mislabeled as
flushed. Raw responses, HOME paths and host names are omitted. Failed JSONL files
remain in the ignored results directory. Preserve the final candidate's summary
in private release evidence; a dirty-source diagnostic is not release evidence.

For a short fixture/command check without starting the campaign:

```sh
node node_modules/vitest/vitest.mjs run --config tests/stress/campaign.config.mjs tests/stress/campaign.fixture.test.mjs
node node_modules/vitest/vitest.mjs run --config tests/stress/campaign.config.mjs tests/stress/campaign.oracle.test.mjs
```

An opt-in scheduling diagnostic uses the same 500-Skill fixture and four real
clients. Set `PITBOX_PACING_CONTROL=1`, then run:

```sh
node node_modules/vitest/vitest.mjs run --config tests/stress/campaign.config.mjs tests/stress/campaign.pacing.test.mjs
```

It compares a synchronized, single-attempt batch with independently seeded
reader think times (3–5 seconds) and writer backoff (1–7 seconds, eight attempts
maximum). Every refused apply requires a fresh preview before retrying. It checks
measured four-way operation overlap and requires each successful writer apply to
overlap an actual reader request. Readers continue while writers retry, within a
24-request bound; no writer waits for readers to finish. Full canonical bundle
hashes, installed bytes, operation actors, final validation and lock cleanup are
checked. Results, including failures, append to unique ignored `results/pacing-*`
files. This diagnostic does not exercise proposal approval or certify campaign
counts, latency classes, three seeds, or release readiness. The final driver uses the bounded retry mechanism with shorter reader pauses;
the frozen budgets are unchanged.

The unloaded campaign collects exactly one matching warm request after each cold
launch: 60 cold launches and 20 warm samples per method. The same pairing under
load avoids redundant reads while preserving the separate minimum for every
class. `campaign.oracle.test.mjs` checks launch/method counts, bounded reader
continuation, and fresh-preview approval/installer retries.

The additional opt-in `campaign.progress.test.mjs` uses the actual batch and
cold/warm helpers with 500 Skills. It requires approval plus sync, then edit plus
removal, each overlapping real readers; checks request status, actors, full hashes,
stale refusal and quiescent validation. Run it with `PITBOX_PACING_CONTROL=1` using
the same Vitest configuration. Its unique `results/progress-*.jsonl` files retain
failed controls too. It is a scheduling control, not proof of the three-seed
campaign's throughput or latency minima. The first control with duplicate registry
scans from the proposer exhausted approval retries; that failed evidence is
retained. Removing those duplicate scans changes scheduling, not acceptance.
The next control approved the proposal but exhausted the installer's eight
attempts. Both controls passed their final integrity checks but failed progression.
This schedule is therefore not yet validated for the full campaign. Preserve these
failures and investigate the preview/apply contention before spending the full
campaign budget; passing unit tests do not establish workload feasibility.

Troubleshooting: insufficient work counts or fewer than 20 latency samples in any
required class means incomplete evidence and fails the test. Setup, 60 unloaded
cold-server launches, quiescent integrity checks and writer throughput all consume
the finite wall budget. Feasibility on the reference machine is not established by
the short diagnostic. Do not raise budgets, pool methods, drop required classes or
rerun until green. Preserve the failing run and investigate with the integrator.
An interrupted runner may leave only start/operation records; absence of a passing
summary is incomplete, never a pass. A fake installer result is not evidence for
real installer or Hermes compatibility.

P7 E2E also appends matrix results to the same ignored JSONL file. Matrix timings
include fixture construction and cleanup; the separate pinned installer timing
includes its subprocess and byte assertions. Run `npm run test:e2e` to reproduce
these entries; they are not duplicated by `test:stress`.

P7 verification (2026-10-31, Windows, Node 24.11.1): all six target
lifecycles and the real local installer passed. Recorded durations: claude-code 3926 ms; agents 4048 ms; pi 3851 ms; opencode 3644 ms; cursor 3699 ms; github-copilot 3935 ms; pinned-installer 152 ms.
The full E2E run passed 31 tests; the complete stress run passed 11 tests in
185.95 s without budget warnings. UI checks passed 329 tests, lint, typecheck
and build. These are isolated fixture results; live and owner checks remain
separate. Offline npm audit reports do not replace a current online audit.


Catalog content coverage also pins Copy 2 additions relative to Copy 1 (+2/-0), shared with the adoption E2E journey.
