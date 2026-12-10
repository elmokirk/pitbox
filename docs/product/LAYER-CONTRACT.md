# Product and workspace layers

Pitbox separates its installed product from the workspace a user creates.

| Layer | Content | Sharing |
|---|---|---|
| L1 Product | CLI, stdio MCP server, local UI, package defaults, schemas, examples, documentation and tests | Public product repository and npm package |
| L2 Workspace | Governed Skills, ingest inputs, Pack definitions, settings, requests, operations and installation receipts | User-controlled data; excluded from product exports |

## Rules

1. Product code and documentation contain no user data, personal paths, credentials or workspace configuration values. Examples use placeholders.
2. Package defaults are read-only fallbacks. User preferences belong in `registry/pitbox.settings.json` in the workspace.
3. New external Skills enter through ingest or adoption, with provenance and scan findings shown before approval.
4. Product exports copy only Git-tracked, allowlisted files, omit Git history and run a leak scan. Workspace state stays excluded.
5. A Pack repository (`pitbox pack export` or `pitbox pack publish`) is the only other tree that leaves a workspace. Each run requires publication eligibility and privacy checks for every member, the content scan, the leak scan with the user's deny terms, a LICENSE for every copied external Skill and the user's explicit apply, bound to the tree hash, host, repository and visibility. Publishing is private by default; a public repository needs the explicit `--public` choice, shown as PUBLIC in the preview. External Skills are referenced, not copied, unless the user asks for a licensed copy.
6. Never treat a successful static scan as a review of Skill behavior or permission to publish user data.

Read [Core concepts](../site/guide/core-concepts.md), [Settings](../site/reference/settings.md) and [Publish a Pack](../site/how-to/publish-a-pack.md) for the user flows.
