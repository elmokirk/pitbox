# Pitbox local UI

Optional Nuxt 4 browser UI. End-user instructions: [Use the Local UI](../docs/site/how-to/use-the-local-ui.md).

## Component map

| Path | Responsibility |
| --- | --- |
| `app/pages/`, `app/components/`, `app/composables/` | Skills, installations, Inbox and private Pack views; reviewed action plans |
| `app/composables/useFeedback.ts`, `app/plugins/api-feedback.client.ts` | Shared error/success toasts and lazy-read failure reporting |
| `app/utils/sourceInput.ts` | Parse supported source links and commands as data |
| `app/components/packs/PackNextSteps.vue` | Saved Pack installation picker and copyable export preview command |
| `app/utils/skillMarkdown.ts` | Markdown rendering with raw HTML and image requests disabled |
| `server/api/` | Bounded request validation and projections of CLI results |
| `server/utils/pitbox.ts` | Local browser guard, fixed CLI operations, snapshots and argument builders |
| `server/utils/agentConnection.ts` | Fixed MCP handshake and tool-list probe |
| `nuxt.config.ts` | Security headers on every response, including static assets |
| `shared/` | Browser/server types and validation constants |
| `../scripts/commands/ui.mjs`, `../scripts/lib/ui-launcher.mjs` | Workspace resolution, loopback listener, opener and owned-process cleanup |
| `../scripts/pack-ui.mjs` | Prepack build, package size checks and leak scan |
| `scripts/runtime-dependency-guard.mjs` | Reject build-only dependencies in client, SSR and Nitro output modules |

The launcher supplies `PITBOX_ROOT`. The CLI and MCP scripts come from the installed package, not the user's workspace. The UI has no owner settings, Skill Lab or agent-chat route. Request arguments are validated by each route or `actionArgs` before reaching a fixed Node spawn.

## Development and checks

Source builds require Node 22.19+ or a supported newer Nuxt runtime. The CLI package requires Node 22.20 or newer (`engines` in the root `package.json`). CI sets `PITBOX_BUILD_NODE` to a Node 22 executable so every runtime lane packs with the supported build runtime.

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
# Set PITBOX_ROOT to an initialized workspace before dev or preview.
npm run dev
# Or, after building:
npm run preview
```

Run these commands from `ui/`. Root `npm test` inspects an existing build using `npm pack --ignore-scripts`; it skips that contract with a message when no build exists. The publish gate always performs the real prepack build. Installation, prepare and build mutate generated directories, so run them sequentially.

## Packaging and maintenance

Run `npm pack --dry-run --json` from the repository root. Prepack uses installed UI dependencies (or installs from `ui/package-lock.json` when missing), clears old output, builds, verifies `server/index.mjs` before packing, removes timestamp-only Nitro metadata, checks packed and unpacked sizes against 6,000,000 bytes, and scans every packed file. Only `ui/.output` ships to npm; the product Git export includes reviewed UI source and its lockfile. Generated output is ignored and never committed. End users run the already built server without downloading Nuxt.

Server rendering stays enabled. Source maps are disabled, Nitro output is minified and self-contained (`noExternals`, with Vue bundled), and only icons found in Vue and TypeScript sources are bundled. This avoids Nitro dependency links that npm does not preserve in tarballs. Both icon collections are named explicitly to resolve hyphenated brand names. Dynamic icon loading and external fallback are disabled, following the [Nuxt Icon client-bundle options](https://nuxt.com/modules/icon).

The scan checks bundled dependency bytes and app bytes. A narrow email exception covers one reviewed email-shaped token in entities' packed HTML decode table, in the reader's compiled client/server chunks only. The source export permits the exact public maintainer contact in glob's locked deprecation notice. Paths, secrets, other email addresses and configured owner deny terms still block. Without the private owner deny-term file, local prepack warns; `npm publish` and `PITBOX_RELEASE=1` refuse to pack. Recheck exceptions and package size when updating dependencies.

Before: adding the original build to the npm file list produced 3,716,957 bytes packed / 11,918,045 unpacked. Source maps alone produced 3,690,229 / 11,775,680. Dropping full icon collections produced 1,635,698 / 6,216,504; minification brought the package below both limits. Current exact numbers are printed by prepack and depend on the release source.

After bundling runtime dependencies, the measured package is approximately 0.99 MB packed / 3.18 MB unpacked. The guarantee is a reproducible file set, not identical bytes: the same package surface is built from locked source and dependencies, while generated SSR metadata can vary between equivalent builds. Generated timestamps, source maps and random app manifests are excluded.

The previous root audit reported zero findings; the previous full UI audit reported 12 entries (11 high, 1 low). These historical counts need a fresh network audit before release. Remaining node-forge/listhen and braces/micromatch findings belong to build tools. A bundler guard inspects module identities before minification and refuses node-forge, listhen, braces, micromatch or esbuild in shipped client, SSR or Nitro chunks. Runtime dependencies must be bundled, with no external node_modules in the package. esbuild is overridden to the already locked 0.28.2, including fontless. Build-tool findings still require maintenance; passing the shipped-module check is not a clean full source audit. In particular, [the node-forge advisory has no patched release](https://github.com/advisories/GHSA-86w9-cpqp-85rv). Recheck upstream fixes before release; do not force an unrelated Nuxt downgrade to silence the audit.
