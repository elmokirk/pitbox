# Offline CLI and MCP acceptance

`release-recovery.e2e.mjs` runs the documented manual-retirement, staged-copy
removal and single-Skill deletion/rebuild procedures in temporary workspaces,
including local Git commits and Pack membership cleanup. Registry-story also
checks that CLI and fresh MCP sessions name a hand-broken Skill and clear the
failure after repair. No real source or agent folder is used.

`adopt-selection.e2e.mjs` exercises the early conflict catalog, an explicitly
chosen divergent copy plus a second unit, strict selected preview/apply, stale
replay refusal, preserved source hashes and final registry validation. Run only
this small journey with `npm run test:e2e -- tests/e2e/adopt-selection.e2e.mjs`.

`55-16-bring-installed.e2e.mjs` uses the 300-Skill fresh agent home to
review a High finding, confirm the batch and verify the operation, per-Skill
outcomes and unchanged installed bytes. The browser journey is
`ui/tests/ux/journeys/55-16.spec.mjs`.

`plugins.e2e.mjs` checks Pi/OpenCode reminder hooks and tools against fake hosts,
real CLI search and MCP-equivalent cached details, the portable Codex bootstrap
over an EOF-terminated stdio session, OpenCode native installation previews and
conflict preservation, and `npm pack --dry-run --ignore-scripts --json` contents.
No installed agent binary or model is invoked by these automated tests.

Run `npm run test:e2e`. The five tests in `flows.e2e.mjs` exercise the implemented CLI portions of flows F1, F3, F6 and F7 plus README Quickstart order. They run `node scripts/skillctl.mjs`, with plan references taken from the immediately preceding preview. MCP requests run through `scripts/mcp-server.mjs` over stdio and exit on EOF.

Each test has an isolated HOME, workspace, Git/npm configuration and cache. A local fake installer copies fixtures for external targets; native target copies still use production code. Network connections are rejected by a preload. No global install, npx download, HTTP server or UI process is launched. Quickstart substitutes a generated local source for its GitHub URL and omits global npm/Git identity setup; live installer/network/UI acceptance remains a separate owner check.

`add-recovery.e2e.mjs` proves that an installer failure after `add --install` activation reports its cause, retains the active source and recovers through a fresh reviewed `sync`, without another add. The same journey repeats five times in `add-install-recovery-5` stress coverage beside existing installations.

Coverage: F1 init → audit → adopt-all → staged → activate, keeping installed originals; F3 selected installs and target-only removal; F6 audit snapshot → diff → reviewed replacement → byte verification; F7 MCP proposal → list/detail/diff → reviewed approval → staged files → scan. Browser presentation is outside this suite.

`data-safety.e2e.mjs` adds P1: preserve edited copies during reviewed replacement; retain four recent backups; hide backups from Git in an old workspace; restore an old copy after fake installer failure or mismatching output; refresh with the workspace on a separate temporary root; refuse batch apply without `--expect`. Forced `EXDEV` fallback, expired retention and upstream-bound batch approval are also covered by root tests.

`change-history.e2e.mjs` extends P3 coverage: CLI edits, the UI bridge's child
environment, MCP client labels (including a client named `pitbox-ui`), existing
and new proposal approval with `--expect`, adopt without a nested-lock failure,
operation actors, cached MCP detail, and Pack export → re-import. The Pack checks
retain the stronger privacy rule: no `skill.yaml`, no actor, and no updated
timestamp except SKILL.md's established date mirror. `tests/edit-api.test.mjs`
also invokes the real UI handlers and verifies the bridge records `pitbox-ui`.
## Tag editing (P4)

`tags.e2e.mjs` bulk-edits 50 generated Skills using an existing and a new tag,
checks case/Unicode normalization, and compares CLI, registry and MCP vocabulary
counts. All writes and short MCP sessions use isolated fixtures.

`installation-states.e2e.mjs` covers P2: every explicit target state, a staged
unversioned differing copy, broken links and invalid reasons. CLI audit, the MCP
snapshot, UI badges and logo mapping agree. Version and changed-file summaries
are checked; UI rendering, shapes and dark warning contrast have client tests.

## Release matrix and documentation (P7)

`harness-matrix.e2e.mjs` installs, refreshes after a workspace edit, verifies the
backup and removes a Skill through reviewed CLI plans for all five physical
targets. Unsync leaves an active declared target `missing`; a separate reviewed
Turn off verifies `not_installed`. Each target duration is printed and appended
to the stress JSONL log. Use `npm run test:e2e -- --disableConsoleIntercept`
if your reporter hides output from passing tests. One separate case runs the pinned local `skills` 1.11.0
package directly, with telemetry disabled and networking blocked. It skips only
if a required network connection is refused, printing and logging the reason;
the fake external installer remains covered by the matrix. Connect tests use
only a fake Claude executable and an isolated Codex config, including conflict
preservation. The real Claude executable is never resolved.

`docs-examples.e2e.mjs` reads the marked maintenance blocks from README and the
command reference, then executes those exact arguments with the local CLI. It
checks doctor, tags, snapshot Updated/Updated by, audit states and a checked
batch update with its plan reference. Git redirects the fixture GitHub source
to a local repository and permits only the file protocol. A short MCP session
checks the copy-ready discovery/detail/installation-request instruction without
installing the result. No UI process is needed. Existing state and history E2E
files cover the remaining classification and actor cases.

P12b: `text-previews.e2e.mjs` runs the F1/F3/F6/F7 text previews and applies each displayed Next command, including replacement backups and request decisions. It needs no JSON flag or server.

54-02: Build with `npm run build --prefix ui`, then run `npm run test:ux --prefix ui`. The 54-02 browser cases delay real installation and Pack responses on first entry and Refresh, check for one loading view, then verify the complete inventory and dismiss the refresh result. The fixture shuts down its local server after each case.

`55-14-agent-in-the-loop.e2e.mjs` checks the library-link preview offline and offers an opt-in real-agent run. See [Run the agent end-to-end check](../../docs/site/how-to/run-agent-e2e.md).
