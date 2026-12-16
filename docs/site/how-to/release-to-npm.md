---
title: "Maintainers: release to npm"
description: Prepare, review and publish the exact Pitbox archive with a bounded first-publication path.
navigation:
  group: Maintainers
  order: 1
---

# Maintainers: release to npm

This checklist is for package maintainers. Complete the configuration and checks before approving a release. Local tests do not prove that npm or GitHub settings are configured.

## Configure the publication boundary

1. Start from the reviewed, clean product tree with fresh Git history. Never push or merge a source branch containing personal data or history into the public repository. Review the file list and obtain owner approval before creating or pushing a public repository.
2. Create `npm-release` with the owner as a **required reviewer**, restrict deployment tags and disable administrator bypass. Verify that the GitHub plan supports these controls. A sole owner must be able to approve their own run; configure self-review accordingly. The YAML environment name alone does not enforce approval.
3. For later releases, on npmjs.com create or re-check the trusted-publisher configuration right before pushing the release tag; unused configurations may expire. Configure repository `elmokirk/pitbox`, workflow `release.yml`, environment `npm-release`. Allow direct `npm publish`; staged publishing alone does not authorize this workflow. The first publication must instead use the bounded bootstrap below. Later versions use only OpenID Connect (OIDC), a short-lived GitHub identity exchanged for npm permission, without token fallback.
4. Create the separate environment `release-preparation`, restricted to reviewed release tags, with the protected environment secret `PITBOX_DENY_TERMS` (one private term per line). It supplies build-time deny terms, never npm credentials. Do not use a repository variable. Each term is masked; scans report only rule codes and counts. Missing terms block preparation.
5. Before the first upload, the owner verifies npm identity, two-factor authentication, package-name availability and permission to create `pitbox`. A missing package document proves neither name availability nor write access. Create a short-lived granular credential with verified first-publication/direct-publish rights and the applicable two-factor policy. Enter it through GitHub's protected secret input as `NPM_BOOTSTRAP_TOKEN` in `npm-release`; never put it in chat, files or logs. Only the bootstrap upload step receives it as `NODE_AUTH_TOKEN`.
6. After the first successful publication, revoke that token, remove its GitHub secret and configure the trusted publisher before releasing a new version. Never publish v0.1.0 again to test OIDC.

The bootstrap follows npm's [public-package instructions](https://docs.npmjs.com/creating-and-publishing-unscoped-public-packages/) and [GitHub provenance example](https://docs.npmjs.com/generating-provenance-statements/). Provenance requires a supported hosted runner and a public repository matching the package repository. Verify current token policies and actual account rights on publication day. Later releases follow [trusted publishing](https://docs.npmjs.com/trusted-publishers/). Local tests establish none of these service settings; this guide changes no settings.

## Pre-release checklist

- Install root and UI dependencies before testing. Set `PITBOX_QA_DENY_FILE` to the path of the private deny-terms file outside the repository, then run `npm run test:export` from the source checkout. It exports to a temporary directory, generates Nuxt types, runs the CI root suite, and cleans up. An unset variable skips this check. The release gate requires a completed run. In the exported repository, run `npm ci`, `npm ci --prefix ui` (including its Nuxt preparation), then `npm test` directly. Both suites must be green.
- Confirm CI is green for the release commit on Linux, macOS and Windows, with Node 22 and 24.
- Enable GitHub Discussions and private vulnerability reporting in the repository settings. Check that both contact links in the issue template work.
- The README links a poster to `docs/assets/pitbox-hero.mp4`, a delivery derivative of the selected v6 launch film. Check its hashes and full-length timing against the [media provenance](../../assets/README.md) before upload. Recording a separate terminal demo GIF from the committed tape is optional.
- Set the repository social preview to `docs/assets/social-preview.png` (1280 x 640) and verify it on GitHub.
- Record both root `npm audit --json` and UI `npm audit --omit=dev --json` before each release. Count distinct advisory IDs separately from affected package entries. The 2026-11-13 prepatch Nuxt 4.6.3 audit had seven distinct roots: two Nuxt advisories, four Forge advisories and one `deepmerge` advisory. The corrected lock uses Nuxt 4.6.4; confirm both Nuxt findings remain absent in a fresh audit. Forge and `deepmerge` still require the separate dispositions below.
- Require Nuxt 4.6.4 or later to address the [malformed page-path advisory](https://github.com/nuxt/nuxt/security/advisories/GHSA-r99w-jh2x-3mg9) and [development workspace-discovery advisory](https://github.com/nuxt/nuxt/security/advisories/GHSA-mjrq-cffv-q4qc). The lock includes the required Nitro 2.13.6, Archiver 8 and Rollup 4.67.4 closure while preserving unrelated versions and platform entries. Release remains conditional on fresh candidate checks. Prepatch raw malformed-path tests reproduced fixture inventory rendering while global security headers remained present; they did not demonstrate an application authorization bypass. The isolated configuration-loader tests cover workspace resolution, not HTTP file disclosure. Neither Nuxt finding is covered by a build-tool exclusion.
- Assess Forge separately: its four recorded advisories are patched in 1.4.3. The inspected `listhen` caller uses certificate/key operations, not the affected verification, TLS-client or HTTP-parser functions. This is bounded caller inspection, not exhaustive non-reachability. Record the actual locked version; an incidental patched resolution is not permission for an independent override or upgrade.
- Keep the unpatched `deepmerge` advisory, `GHSA-gcqx-w48m-w2h4`, visible via Nuxt → Nitro → `@rollup/plugin-node-resolve`. The inspected resolver uses it only to copy fixed build-time defaults, not HTTP or Skill input. No patched version is listed; a Nuxt downgrade is not a patch. The server/client module-identity guard rejects Forge/`listhen` and `deepmerge` in shipped chunks before minification. Renew that bounded build-only evidence with a fresh guarded build, package inspection and package gate for the actual release output; an old build or clean root audit is not enough. Do not describe the UI audit as clean while findings remain.
- Confirm the release tag equals `v` plus the `package.json` version.

## First publication

Use this sequence for v0.1.0, after completing the configuration above. Each owner approval applies only to its named action; local checks do not authorize publication.

1. Obtain owner approval for the reviewed public product repository with fresh Git history. Verify that it is public and matches the package repository before requesting provenance.
2. Configure and verify both environments as described above, including protected deny terms and `NPM_BOOTSTRAP_TOKEN`. The owner checks npm identity, package-name rights and two-factor policy privately; never record credential values.
3. Complete the Pre-release checklist, including both audits and any bounded dependency dispositions. After separate owner approval to create and push `v0.1.0`, push that matching version tag. This run only prepares; confirm its checks pass and upload is skipped.
4. After owner authorization, start the bootstrap dispatch at the same tag. It prepares a new candidate in its own run:

   ```bash
   gh workflow run release.yml --repo elmokirk/pitbox --ref v0.1.0 -f bootstrap=true
   ```

5. Download the artifact from this dispatch. Review its manifest, hashes, product commit and tests, then approve this concrete upload in `npm-release`. The upload verifies those bytes without rebuilding.
6. Verify registry metadata, the downloaded tarball, provenance and a fresh installation against this run's artifact. If an upload fails or its outcome is unclear, stop and inspect registry state before any retry; follow Troubleshooting below.
7. Revoke the bootstrap token after confirmed publication and remove its protected GitHub secret.
8. Configure and re-check the trusted publisher before a later version, which uses OIDC only. Never republish v0.1.0 to test authentication.

## Review and publish

Transmission, service settings, public visibility, tag creation and the concrete npm upload each need a separate maintainer decision at their milestone. `.github/workflows/release.yml` accepts only the public product repository and a tag equal to `v` plus the `package.json` version. Branch dispatches, mismatched tags and unsupported events fail before preparation. Provenance identifies the product commit; private source/export mappings stay private.

After tag verification, release calls `ci.yml` from the same commit and waits for
its full Linux, Windows and macOS matrix on Node 22 and 24, including tarball
installation and the UI checks. A failed or cancelled matrix prevents publication.
CI is callable through `workflow_call`; its workflow-specific concurrency group
keeps the release's CI call separate from standalone CI runs. Recommend tag
protection for `v*`, restricting creation and changes to authorized maintainers.
Keep owner approval before pushing any release tag.

For **v0.1.0**, a tag push **only prepares** a package; it cannot upload. Once first-publication prerequisites are ready and the owner authorizes the run, explicitly dispatch at the same matching tag with `bootstrap=true`:

```bash
gh workflow run release.yml --repo elmokirk/pitbox --ref v0.1.0 -f bootstrap=true
```

A v0.1.0 dispatch without bootstrap also prepares only. Bootstrap is refused for later versions and tag-push events. The bootstrap dispatch builds a new candidate in its own run; review that artifact before approving upload. It never reuses an earlier tag run's archive. Later versions select OIDC automatically at matching version tags.

The `prepare` job uses `release-preparation` for protected deny terms. It runs root and UI source checks, then packs once. Prepack owns the single UI build using the recorded Node 22 runtime and enforces notices, size and leak checks. Packing and upload use Node 24 with npm `11.12.1`, without dependency caches. The package gate installs that exact tarball in an isolated home, exercises CLI/UI behavior and checks npm integrity before and after the journey. Built-UI HTTP checks follow.

Preparation persists only four files as `pitbox-<version>-<run-id>-<attempt>` for seven days:

- `pitbox-cli-<version>.tgz`: the tested archive.
- `manifest.json`: unchanged pack output with the package file list and integrity.
- `origin.json`: public product URL/commit/tag, run/attempt, artifact name, package identity, SHA-256, SHA-512 integrity and manifest SHA-256.
- `SHA256SUMS`: SHA-256 checksums for the archive, pack manifest and origin record.

The run summary records the metadata digest; preparation passes it and the uploaded artifact ID directly to `upload`. Keep the sanitized origin record and checksum/file manifests with the release evidence. Public distribution of these records remains a separately approved release action. No HOME, configuration, deny-term or private instance files enter this artifact.

**After the artifact exists**, the owner downloads it from that run, checks its manifest, hashes, product commit and tests, then approves the concrete upload in `npm-release`. Upload downloads only that artifact ID from the current run. It verifies GitHub's artifact metadata against the expected run, commit and name, then rejects unexpected/missing files, invalid metadata, unsafe filenames, changed hashes, wrong version or origin. The trusted metadata digest also rejects replacement of an archive together with its checksum file. Both artifact actions are pinned to Node 24 releases; the downloader explicitly fails on digest mismatch. Independent metadata checks also enforce source and run identity ([artifact handoff](https://docs.github.com/en/actions/tutorials/store-and-share-data)).

Upload never rebuilds, packs or runs package scripts. It publishes verified bytes with `--ignore-scripts --access public --provenance`. Registry fetch retries are disabled for both upload modes. OIDC requires the GitHub identity variables and clears token credentials, including the registry auth placeholder; a failed exchange has no usable token fallback. No automatic retry or alternative authentication is attempted. If an upload fails or its outcome is unclear, stop and read registry state before deciding another action. Never reuse a published version or move its tag. After publication, compare registry metadata, downloaded tarball SHA-256/SHA-512, provenance and a fresh installation with this exact run's artifact. Local rehearsals and other OS builds can have different hashes.

For a local rehearsal of an existing artifact, set `PITBOX_RELEASE_TARBALL` to its
absolute path and `PITBOX_RELEASE_MANIFEST` to the JSON output of the same
`npm pack --json` invocation, then run `npm run test:gate`.

Packaging and artifact checks accept npm 11's single-item JSON array and npm
12's object keyed by `@pitbox/cli`. Both must describe exactly one `@pitbox/cli` package
with valid file paths and sizes. The same package-content, privacy, integrity
and 6 MB size checks still apply; the publishing job remains pinned to npm 11.12.1.

## Adoption preview test failures

The adoption text-preview check in `tests/harness-coverage.test.mjs` requires no
spawn error, no termination signal, exit status exactly 0 and the existing `Next:`
command with its plan reference. Its assertion message includes `status`,
`error.code` and `error.message` when available, `signal`, complete `stderr` and
`stdout`, and `elapsedMs`. Inspect these together before investigating an empty
preview; keep the diagnostic with the failed run.

Run the focused check and its diagnostic regressions from a development checkout:

```bash
node node_modules/vitest/vitest.mjs run tests/harness-coverage.test.mjs -t "diagnoses adoption text preview preparation failure|rejects an unsuccessful adoption process|prints compact group counts and clear"
```

The regressions inject `ENOSPC` and `EACCES` into temporary candidate preparation
in real CLI children, using only disposable homes and temporary folders. Both
must exit 1 with empty stdout and the injected error on stderr, leaving source
and workspace bytes unchanged and no adoption preparation directories behind.
The controls require a successful preview; the existing plan, stale-reference
and apply checks remain in place. These injected errors exercise error handling
without filling a disk or changing real permissions. They do not establish the
cause of an earlier empty preview. If that run lacks process diagnostics, its
cause remains unresolved; a later passing run does not prove a historical fix.
The child-process deadline remains 20 seconds.

## Troubleshooting

- Nuxt security update produces unrelated lockfile churn: retain the complete resolver delta and stop for integration assessment. Do not use a broad update, audit fix, deduplication or extra overrides to force completion. Preserve unrelated direct versions. The Nuxt 4.6.4 line requires Nitro 2.13.6 and its Archiver 8 closure; justify those separately from unrelated packages refreshed within unchanged ranges. Use a supported UI build runtime (Nuxt requires Node `^22.22.3 || ^24.15.0 || >=26.0.0`), without changing the root CLI engine policy. After resolving the scoped lock, build afresh, set `PITBOX_REQUIRE_BUILT_UI=1`, and run `node node_modules/vitest/vitest.mjs run tests/ui-built.test.mjs tests/nuxt-workspace.test.mjs`. Malformed page targets must return 404 without fixture inventory, ordinary page/assets must still work, and global headers must remain present. Required skipped or failed checks keep the release incomplete.

- Package gate installer trace fails after installation succeeds: the gate must observe the instrumented installer child, not just the npx package resolution parent; the actual installer is the resolved CLI child. Its trace matcher accepts `skills add`, npm's POSIX shell form `sh -c 'skills' add`, and the Windows command-shell wrapper. Run `node node_modules/vitest/vitest.mjs run tests/publish-gate-trace.test.mjs` for positive and negative controls without packing or installing dependencies. The real package gate still checks the consumer journey, no Python launch and no listening port before starting the UI. A `spawn git init` line in the diagnostic is process context; inspect the failed assertion before assigning a cause.

- Add/install recovery times out: retain the original timeout and measure the CLI phases before attributing a cause. The root recovery test reuses the existing disposable stress workspace without generating extra Skills or running unrelated initialization. Both early and partial-copy failures stay in one test with its existing 30-second limit. Each journey still checks full bundle hashes, neighboring installations, fresh reviewed plans and exact repaired bytes; the partial-copy journey also checks ordinary-sync refusal without mutation and the replacement backup. One final status read checks both recovered Skills and one validation checks the entire workspace. Single-variant stress calls retain status and validation after each of their five cycles. Run `node node_modules/vitest/vitest.mjs run tests/add-journey.test.mjs` for focused root coverage, then run the recovery E2E and stress scenario on the integrated candidate. A local pass does not establish the cause of a hosted runner's timeout or replace its OS matrix.

- Third-party notices changed: after building the UI with the locked dependencies, run `node scripts/build-third-party-notices.mjs`, review the bundled package list and upstream licence texts in `THIRD-PARTY-NOTICES.md`, then commit the result. The offline notices test compares regenerated output with that committed file; without a UI build, this regeneration check is explicitly skipped. Prepack always builds and refuses stale notices. When reviewed upstream copyright email addresses change, update the exact notice SHA-256 in `scripts/commands/export.mjs`; changed notices receive no email exception until reviewed. Path, secret and owner deny-term checks still apply. Fonts remain covered by `ui/.output/public/licenses/fonts.txt`.

- Notices generation times out: the generator first validates package manifests with at most eight reads, then shares eight source-read slots across individual files. A large package can use free slots for its own files, so it does not finish in a single-file queue after other packages complete. Source paths are traversed as slots become free; source text is released after analysis. It reads every eligible source and preserves lockfile order, licence bytes and build-tool ownership evidence for shared code. No results are cached between runs. With the existing build and locked dependencies in place, run `npx vitest run tests/third-party-notices.test.mjs tests/third-party-notices-io.test.mjs` to check regeneration, progress past a blocked file both across and within packages, final-source ownership evidence and read-failure handling without rebuilding. The regeneration subprocess keeps its 60-second limit. If it still times out, retain the error and investigate source reads and scheduling before releasing; a timeout alone does not identify its cause. Keep the byte comparison and licence checks enabled.

  Package manifests and sources use native `fs.readFile` through `node:util`'s `promisify`, following [Node's callback API performance guidance](https://nodejs.org/api/fs.html#callback-example). Verify the complete generator on the release candidate; a small read-API comparison proves neither a full-generation speedup nor the cause of a timeout.

  The root `npm test` run uses Vitest's [sequential project groups](https://vitest.dev/config/sequence.html#grouporder): `tests/third-party-notices.test.mjs` finishes before the other root test files start. The remaining files keep their four-worker pool. This prevents overlap within that run; other processes can still compete for resources. Every root test file remains selected once, and positional file filters continue to select only matching files. `npm run test:gate` still selects only `tests/*.gate.mjs`. The 30-second default test limit, 180-second hook limit and separate E2E, stress and UI configurations remain unchanged. To check file selection without executing tests, run `npx vitest list --filesOnly --json`; put any positional file filters before `--json`.

- Tag/bootstrap rejected: select the exact version tag. Only an explicit v0.1.0 dispatch may request bootstrap; first-version tag pushes never upload.
- Artifact identity/integrity rejected: stop and keep the failed run. Inspect the artifact ID, run/attempt, product SHA, file set and hashes. Do not replace expected digests or select another run's archive. New preparation requires new review before upload.
- Artifact expired or partial rerun rejected: artifacts have a 7-day retention window; approval after expiry cannot use them. **Re-run failed jobs** may reuse preparation from an earlier attempt, which fails the current attempt binding. Keep the failed run. After any failed or unclear upload, inspect registry state first. Only if the version is confirmed unpublished, use **Re-run all jobs** or a new dispatch to prepare a fresh candidate, then obtain fresh owner approval before upload. Never blindly retry publication, reuse a published version or move its tag.
- Invalid npm pack manifest: retain the JSON output from the exact pack invocation and check that it contains one `pitbox` entry, a tarball filename, numeric sizes and a non-empty file list. Empty, multiple or foreign package entries and malformed files are refused before artifact selection. Do not select the first entry or edit the manifest to bypass the refusal.
- Waiting for approval: the required reviewer checks the completed preparation artifact within its 7-day retention window before approving `npm-release`. Missing or expired artifacts, failed gates or unsupported environment protection block release; follow the recovery steps above.
- Deny terms missing or leak scan failed: the owner corrects the environment secret or removes the finding from the source, then reviews a new candidate. Keep private terms out of issue reports.
- First upload returns 403 or has no token: stop; the owner privately verifies the bootstrap secret, first-package rights and two-factor policy. For later-version 403 responses, re-check the trusted-publisher configuration, direct-publish permission and expiry. Never add a token fallback or drop provenance.
- npm rejects the identity: check the trusted publisher repository, workflow filename and environment on npmjs.com; confirm direct `npm publish` is allowed; a local test cannot verify that service configuration.

Related: [Installation](../getting-started/installation.md), [JSON contract](../reference/json-contract.md), and [Security scan](../guide/security-scan.md).
