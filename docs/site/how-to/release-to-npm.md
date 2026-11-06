---
title: Release to npm
description: Maintainer prerequisites for publishing a reviewed Pitbox version through GitHub trusted publishing.
navigation:
  group: How-To
  order: 15
---

# Release to npm

This checklist is for package maintainers. Complete the configuration and checks before approving a release. Local tests do not prove that npm or GitHub settings are configured.

## Configure the publication boundary

1. Start from the reviewed, clean product tree with fresh Git history. Never push or merge a source branch containing personal data or history into the public repository. Review the file list and obtain owner approval before creating or pushing a public repository.
2. Create the GitHub environment `npm-release`. Add a required reviewer if you want a human approval before the publishing job starts, and restrict deployment tags as appropriate.
3. On npmjs.com, create or re-check the trusted-publisher configuration right before pushing the release tag; new configurations that have not published may expire after a short window. Configure the package's trusted publisher for GitHub Actions: repository `elmokirk/pitbox`, workflow filename `release.yml`, environment `npm-release`. All three must match the workflow. Allow direct `npm publish` in the trusted publisher configuration; new configurations default to staged publishing, which does not authorize this workflow's direct publication. No long-lived npm token is needed.
4. Add the environment secret `PITBOX_DENY_TERMS`, with one private deny term per line. Do not use a repository variable. The workflow registers each term for log masking; the package scanner reports only rule codes and counts, including when filenames contain case variants of a private term. Missing terms block a release package.

## Pre-release checklist

- Install root and UI dependencies before testing. Run the exported product suite from the source checkout: `PITBOX_EXPORT_SUITE=1 npx vitest run tests/export-product.test.mjs`. It generates Nuxt types from the exported UI configuration before running the suite. In the exported repository, run `npm ci`, `npm ci --prefix ui` (including its Nuxt preparation), then `npm test` directly. Both suites must be green.
- Confirm CI is green for the release commit on Linux, macOS and Windows, with Node 22 and 24.
- Enable GitHub Discussions and private vulnerability reporting in the repository settings. Check that both contact links in the issue template work.
- Optional: record the terminal demo GIF from the committed tape; the README hero (`docs/assets/pitbox-hero.gif`, linked to the MP4) is already in place.
- Set the repository social preview to `docs/assets/social-preview.png` (1280 x 640) and verify it on GitHub.
- Run `npm audit --omit=dev` in `ui/` before each release. The 2026-11-05 audit reports seven low package entries from one `deepmerge` advisory, `GHSA-gcqx-w48m-w2h4`, via Nuxt → Nitro → `@rollup/plugin-node-resolve`. The inspected resolver uses it only to copy fixed build-time defaults, not HTTP or Skill input. No patched version is listed; the suggested Nuxt downgrade is not a patch. The server/client module-identity guard rejects `deepmerge` in shipped chunks before minification. A fresh guarded build, package inspection and package gate must pass for the actual `ui/.output` being released; an old build or clean root audit is not enough. This is a build-only disposition, not a claim that the UI dependency audit is clean.
- Confirm the release tag equals `v` plus the `package.json` version.

## Review and publish

The owner reviews the release candidate, test results and package file list before approving a tag push. `.github/workflows/release.yml` accepts only a `v` tag equal to `v` plus the `package.json` version. A branch dispatch or mismatched tag fails the verification job and cannot reach publishing. For a manual retry, select the matching tag in the workflow dispatcher.

After tag verification, release calls `ci.yml` from the same commit and waits for
its full Linux, Windows and macOS matrix on Node 22 and 24, including tarball
installation and the UI checks. A failed or cancelled matrix prevents publication.
CI is callable through `workflow_call`; its workflow-specific concurrency group
keeps the release's CI call separate from standalone CI runs. Recommend tag
protection for `v*`, restricting creation and changes to authorized maintainers.
Keep owner approval before pushing any release tag.

The publishing job runs in `npm-release`, installs exactly npm `11.12.1` on Node 24 without a dependency cache, and repeats the CLI, package and UI gates before `npm publish`. UI builds use the recorded Node 22 runtime. npm trusted publishing exchanges the job's short-lived OpenID Connect identity (OIDC) for publication permission and emits provenance.

The job packs once with the owner's deny terms and records the tarball's SHA-256.
The package gate installs that exact tarball, checks its npm integrity before and
after the consumer journey, and exercises its CLI and UI in an isolated home.
Immediately before upload the workflow checks the recorded SHA-256 again and
publishes the tarball with lifecycle scripts disabled, avoiding a second build.
For a local rehearsal of an existing artifact, set `PITBOX_RELEASE_TARBALL` to its
absolute path and `PITBOX_RELEASE_MANIFEST` to the JSON output of the same
`npm pack --json` invocation, then run `npm run test:gate`.

Packaging and artifact checks accept npm 11's single-item JSON array and npm
12's object keyed by `pitbox`. Both must describe exactly one `pitbox` package
with valid file paths and sizes. The same package-content, privacy, integrity
and 6 MB size checks still apply; the publishing job remains pinned to npm 11.12.1.

## Troubleshooting

- Package gate installer trace fails after installation succeeds: the gate must observe the instrumented installer child, not just the `npx skills@1.7.4` parent. Its trace matcher accepts `skills add`, npm's POSIX shell form `sh -c 'skills' add`, and the Windows command-shell wrapper. Run `node node_modules/vitest/vitest.mjs run tests/publish-gate-trace.test.mjs` for positive and negative controls without packing or installing dependencies. The real package gate still checks the consumer journey, no Python launch and no listening port before starting the UI. A `spawn git init` line in the diagnostic is process context; inspect the failed assertion before assigning a cause.

- Add/install recovery times out: retain the original timeout and measure the CLI phases before attributing a cause. The root recovery test reuses the existing disposable stress workspace without generating extra Skills or running unrelated initialization. Both early and partial-copy failures stay in one test with its existing 30-second limit. Each journey still checks full bundle hashes, neighboring installations, fresh reviewed plans and exact repaired bytes; the partial-copy journey also checks ordinary-sync refusal without mutation and the replacement backup. One final status read checks both recovered Skills and one validation checks the entire workspace. Single-variant stress calls retain status and validation after each of their five cycles. Run `node node_modules/vitest/vitest.mjs run tests/add-journey.test.mjs` for focused root coverage, then run the recovery E2E and stress scenario on the integrated candidate. A local pass does not establish the cause of a hosted runner's timeout or replace its OS matrix.

- Third-party notices changed: after building the UI with the locked dependencies, run `node scripts/build-third-party-notices.mjs`, review the bundled package list and upstream licence texts in `THIRD-PARTY-NOTICES.md`, then commit the result. The offline notices test compares regenerated output with that committed file; without a UI build, this regeneration check is explicitly skipped. Prepack always builds and refuses stale notices. When reviewed upstream copyright email addresses change, update the exact notice SHA-256 in `scripts/commands/export.mjs`; changed notices receive no email exception until reviewed. Path, secret and owner deny-term checks still apply. Fonts remain covered by `ui/.output/public/licenses/fonts.txt`.

- Notices generation times out: the generator first validates package manifests with at most eight reads, then shares eight source-read slots across individual files. A large package can use free slots for its own files, so it does not finish in a single-file queue after other packages complete. Source paths are traversed as slots become free; source text is released after analysis. It reads every eligible source and preserves lockfile order, licence bytes and build-tool ownership evidence for shared code. No results are cached between runs. With the existing build and locked dependencies in place, run `npx vitest run tests/third-party-notices.test.mjs tests/third-party-notices-io.test.mjs` to check regeneration, progress past a blocked file both across and within packages, final-source ownership evidence and read-failure handling without rebuilding. The regeneration subprocess keeps its 60-second limit. If it still times out, retain the error and investigate source reads and scheduling before releasing; a timeout alone does not identify its cause. Keep the byte comparison and licence checks enabled.

  Package manifests and sources use native `fs.readFile` through `node:util`'s `promisify`, following [Node's callback API performance guidance](https://nodejs.org/api/fs.html#callback-example). Verify the complete generator on the release candidate; a small read-API comparison proves neither a full-generation speedup nor the cause of a timeout.

  The root `npm test` run uses Vitest's [sequential project groups](https://vitest.dev/config/sequence.html#grouporder): `tests/third-party-notices.test.mjs` finishes before the other root test files start. The remaining files keep their four-worker pool. This prevents overlap within that run; other processes can still compete for resources. Every root test file remains selected once, and positional file filters continue to select only matching files. `npm run test:gate` still selects only `tests/*.gate.mjs`. The 30-second default test limit, 180-second hook limit and separate E2E, stress and UI configurations remain unchanged. To check file selection without executing tests, run `npx vitest list --filesOnly --json`; put any positional file filters before `--json`.

- Tag rejected: check `package.json` at the selected tag; a branch or another version is refused.
- Artifact integrity mismatch: stop publication. Investigate the changed archive and rebuild and test a new candidate; never replace the expected hash to bypass the check.
- Invalid npm pack manifest: retain the JSON output from the exact pack invocation and check that it contains one `pitbox` entry, a tarball filename, numeric sizes and a non-empty file list. Empty, multiple or foreign package entries and malformed files are refused before artifact selection. Do not select the first entry or edit the manifest to bypass the refusal.
- Waiting for approval: the environment's required reviewer must review the GitHub run.
- Deny terms missing or leak scan failed: the owner corrects the environment secret or removes the finding from the source, then reviews a new candidate. Keep private terms out of issue reports.
- Publish returns 403: re-check the trusted-publisher configuration on npmjs.com, including whether an unused configuration expired.
- npm rejects the identity: check the trusted publisher repository, workflow filename and environment on npmjs.com; confirm direct `npm publish` is allowed; a local test cannot verify that service configuration.

Related: [Installation](../getting-started/installation.md), [JSON contract](../reference/json-contract.md), and [Security scan](../guide/security-scan.md).
