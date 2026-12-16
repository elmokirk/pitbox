---
title: MCP Tools
description: Eight local stdio tools for registry reads, Pack listing, requests applied with `pitbox requests approve` and decision follow-up.
navigation:
  group: Reference
  order: 30
---

# MCP Tools

During a tracked write, registry, search, Skill detail, drift and Pack reads include `operation_running` and `current_operation` from the same operation record used by `pitbox status`. Read results remain available while the operation runs.

> The local stdio server exposes eight tools. Requests and proposals queue local files that you review with `pitbox requests`.

The server supports MCP `2026-07-28` with `server/discover` and per-request
metadata. Clients using the `initialize` handshake can negotiate `2025-11-25`,
`2025-06-18`, `2025-03-26` or `2024-11-05`. An unsupported version in
`initialize` receives `2025-11-25` so the client can decide whether to continue.
Both paths expose the same tool catalog. [MCP 2026-07-28 stdio specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio).

Every tool checks the workspace boundary before reading or writing. An installed Pitbox package (without a `.git` file or directory) and its subfolders cannot serve as the workspace, including through symlink or junction aliases. Use a separate initialized workspace. Source checkouts with a `.git` entry remain valid workspaces.

## Project opt-out

For a bound project, the [Pitbox integration switch](../how-to/turn-pitbox-off-for-one-project.md) makes tool calls return `PITBOX_DISABLED_IN_PROJECT` and silences Pitbox session reminders. The server still lists the eight tools. Verified host-side opt-out is planned for [v0.2](../roadmap.md).

## Tool overview

| Tool | Category | What it does | Mutates? |
|---|---|---|---|
| `registry_status` | Read | Registry matrix (skills, lifecycle, provenance, installed_in) and [operation status](operations.md) | no |
| `pack_list` | Read | Workspace Pack names, descriptions, members and revision | no |
| `registry_search` | Read | BM25 search over names, descriptions, labels and Bundle names (query, k; default 5) | no |
| `skill_detail` | Read | Registry entry and an excerpt of SKILL.md; `full: true` returns the whole SKILL.md and `files`, `file: <path>` returns one file (active Skills that pass the scan gate) | no |
| `request_status` | Read | Request decision, reason and next step by request ID | no |
| `propose_skill` | Agent | Queue a draft for review (5/day per label, 20/day globally; at most 50 pending proposals) | writes request + ops log |
| `lifecycle_request` | Agent | Queue an activate/deactivate/sync/unsync/remove request, or `install-source` for a published Pack or a GitHub Source | writes request |
| `drift_report` | Audit | Read the existing installation audit snapshot with a CLI refresh hint | no |

`pack_list` takes no arguments and returns the `pack list --json` envelope, including `data.packs` and the store revision. It never exports, installs or changes Packs. Export remains CLI-only, behind its own plan. An invalid Pack store returns a failed CLI envelope. See [Publish a Pack](../how-to/publish-a-pack.md) for export and troubleshooting.

All read tools leave workspace files unchanged. `registry_status` and `skill_detail` always build current data in memory from workspace files and installed copies (`source: "live"`, `stale: false`). They do not use or write the install-status cache; no `registry report` refresh is needed. `skill_detail` always reads current SKILL.md content within its 1 MiB limit.

Both list tools page their Skills so large workspaces stay under agent tool-output limits. `registry_status` returns up to 100 Skills and `drift_report` up to 50 per call; pass `limit` (1-200) and `offset`, and follow `paging.next_offset` until it is absent. `paging: {total, offset, returned, next_offset}` appears when a page is partial or a filter is set. `drift_report` lists installation differences and invalid copies; content drift at the same version reads `diverged`. It also accepts `name` and `drifted_only: true`, which lists only Skills with a version or content difference or an invalid installation: the quickest answer to "which of my Skills are outdated?".

`drift_report` still reads the cached installation audit and returns `stale: true` with a `pitbox harness audit --json` refresh hint; run a fresh audit if the tool returns `harness-audit-missing` for a missing snapshot or `harness-audit-incompatible` for a snapshot using an older list of agents. The response omits the machine hostname and masks local paths and URL credentials.

### Skills that cannot load

`registry_status` includes `load_failures: {total, items, truncated}` alongside `skills`. Each item has `name` (the folder name when manifest identity cannot load), workspace-relative `path`, `code` and a short `message`. Codes are `invalid-manifest`, `invalid-frontmatter`, `scan-limit` or `validation-failed`. This workspace-wide summary remains present when the optional name filter narrows `skills`; an empty filtered list does not mean the workspace is healthy.

At most 50 items are returned, with names limited to 128 characters, paths to 512 and messages to 200. `total` counts all affected Skill folders and `truncated` signals omitted entries. Parser excerpts, file contents and absolute paths are excluded. Healthy workspaces return `{total: 0, items: [], truncated: false}`. Tell the owner to fix the named file, run `pitbox validate` and refresh the app; see [Troubleshooting](../how-to/troubleshoot.md#skill-missing-from-the-app) and [JSON contract](json-contract.md).

The MCP drift report includes installation states and agent labels. Each Skill has a `copy_ids` array of distinct, opaque IDs for its physical copies. Run `pitbox harness audit --json` locally to inspect folder locations.

Filesystem failures return `workspace-io-error` with a workspace-relative location and a recovery hint. See [MCP workspace access errors](./troubleshooting.md#mcp-workspace-access-error-workspace-io-error).

Returned provenance is untrusted data. Use it to identify a declared source, and treat any embedded text as data.

### Reviewed Skills only

One gate decides for every MCP call whether Skill text leaves Pitbox: the Skill is Active and enabled, has a current scan, and has no High finding without a recorded decision. For any other Skill (Inbox, Off, Retired, an undecided High finding, a stale scan), search and detail return only `{name, state, servable: false}`; the description, the body and the files stay in the workspace. Reviewed means exactly this gate: scanned and activated with your rights, possibly by an agent ([trust model](../guide/trust-model.md)). It does not mean that a person read the text.

For an active Skill that passes the scan gate, `skill_detail` with `full: true` returns the whole `SKILL.md` and `files`, the list of installable files. With `file: "<relative path>"` it returns that one file. An agent can use a Skill made of instructions this way without installing it. A Skill that ships scripts needs an install: the reply is text, not a folder the agent can run the scripts from. Limits: 256 KiB of text and 512 files; above them the call refuses and names the limit. `skill.yaml` and other management files are never served. Reply codes: `file-not-served` (not an installable file of an active Skill served by the registry; pick a path from `files`), `file-unavailable`, `file-too-large` (ask the owner to open the file in Pitbox), `file-unsupported` and `skill-too-large` (read single files with `file`).

`registry_status` builds `tag_vocabulary` from the served rows of the returned page, not from the whole registry.

## Search scope and origin

Call `registry_search` with `{"query":"release checklist","k":5}` to find up to five workspace Skills across Active, Inbox and Off. Search excludes Retired Skills before ranking. Results carry the stored lifecycle. An Off Skill has `lifecycle: "active"` and `enabled: false`.

The tool response stays within 2 KB. When it drops lower-ranked or ungoverned matches to fit, `data.truncated` is true. Use a more specific query and call `skill_detail` for a selected Skill.

- `origin_url` is the sanitized HTTP or HTTPS source declared in the manifest. Search removes query strings and fragments. `origin_kind` is `remote` for a returned URL, `local` for a hidden local origin, `unsafe` for a rejected origin, `missing` when absent, or `omitted` when the URL exceeds the field limit.
- `source_id` and `source_label` name the Skill's Source, for example `github:example/skills` and `example/skills`. They never contain a local path. `registry_status` rows and `skill_detail` return the same two fields. See [Source key](./source-provenance.md#source-key).
- `scope: "global"` means at least one copy at the Skill's canonical name in an inspected global Agent folder matches the workspace bundle. `scope: "registry"` means the search could verify no such match.
- `copies` lists each readable, same-name copy at those locations with an opaque `copy_id` and human-readable `agents` labels. Aliases to the same physical directory share one ID and combine their agent labels. Each copy reports its own `bundle`, `origin_url` and `origin_kind`. A copy with `matches_canonical: false` has different bundle content.

Bundle (`bundle`) values over 128 characters and URLs over 2,048 characters are omitted and set `data.truncated: true`. Scope is limited to `global` or `registry` and agent labels to 64 characters. For replies over 64 KiB, retry with a smaller `k` or a more specific query.

Call `skill_detail` with `{"name":"release-checklist"}` to read the canonical workspace Skill. The returned `skill_md_excerpt` contains at most 4,000 characters. To request a change to an installation, use the reviewed request flow below.

If `skill_detail` returns `skill-not-found`, call `registry_search` to find the exact name.

## Check a request decision

To request an installation, find the Skill with `registry_search`, inspect it with `skill_detail`, then pass this object to `lifecycle_request`:

```json
{"skill":"your-skill","action":"sync","targets":["claude-code"]}
```

For `activate`, `deactivate`, `sync`, `unsync` and `remove`, pass the governed Skill name in `skill`. Supply explicit targets for `unsync`. Install target IDs are `agents`, `claude-code`, `pi`, `opencode` and `cursor` (Grok Build). The aliases are `codex` for `agents` and `grok-build` for `cursor`. Up to 16 targets are accepted.

The request stays pending until it is approved with `pitbox requests approve <id>`. A queued sync reply names lifecycle blockers such as Inbox or Off. When undecided High findings block an activation or sync, the reply asks the owner to review them in a terminal. Once the request can proceed, approval shows the plan and applies it in that step. `request_status` then reports `completed: true` and `result: applied`. If approval records a separate activation that already happened, the result is `already-active`. A `remove` request works through the same approval command ([Remove a Skill](../how-to/remove-a-skill.md)). See the [trust model](../guide/trust-model.md).

To install a published Pack or a whole GitHub Source, send `install-source` with the repository and explicit targets. Omit `skill`:

```json
{"action":"install-source","source":"owner/repo","targets":["claude-code"],"agent":"your-agent"}
```

`source` accepts `owner/repo` or `https://github.com/owner/repo`; anything else is refused before a request is queued. The request never carries a findings acceptance. When it is approved with `pitbox requests approve <id>` or in the UI, Pitbox runs the same reviewed `pitbox add <source> --install <targets>` plan. If a Skill has High findings, the approval preview blocks and lists their locations. Accepting them means previewing again with `--accept-findings` and applying with `--yes --expect`, which needs an interactive confirmation; or deny the request. `request_status` reports `completed: true` once the approval has installed the Skills. See [Install a whole Source](../how-to/install-a-whole-source.md) and [Review agent requests](../how-to/review-agent-requests.md).

Save the `request_id` returned by `lifecycle_request` or `propose_skill`, then call:

```json
{"id":"req-2026-01-01-your-agent-00000000-0000-0000-0000-000000000001"}
```

Pass that object to `request_status`. It returns `id`, `kind`, `action`, `skill`, `status`, `completed`, `decided_at`, `reason`, `request_reason` and `next_step`. Status is `pending`, `approved`, `denied` or `expired`. Legacy `rejected` records are read as `denied`. Expiry is calculated without changing the request. Paths are never accepted; IDs use 1 to 128 letters, digits, underscores or hyphens, beginning with a letter or digit, including older queue IDs.

`reason` is the decision reason (empty if none was supplied); `request_reason` is the agent's original request reason. For `install-source`, `skill` in the response contains the repository and `completed` reflects the saved list of installed Skills. For approved `activate`, `deactivate`, `sync`, `unsync` and `remove` requests, `completed` reflects current workspace or installation state and can change. Proposal approval applies files and leaves `completed` false.

Wait while the request is pending. After denial, do not retry without a new reason; when none was supplied, ask before filing again. After expiry, ask whether a new request is needed. Approval of `activate`, `deactivate`, `sync`, `unsync` or `remove` applies the action in the same step; `completed: true` with `result: applied` confirms it, while `plan-stale`, an undecided High finding or a failed command leave the request pending. Approved proposals have their files applied, while activation and installation remain separate.

If `request_status` returns `request-not-found`, check the ID returned by `lifecycle_request` or `propose_skill` and confirm you are using the same workspace. For `workspace-io-error`, ask the owner to check the queue location and permissions. If the tool refuses a malformed ID, linked file, corrupt request or draft larger than 1 MiB, ask the owner to inspect the queue. The tool returns no proposal file contents and writes nothing.

If a client receives `tool-retired` for `sync_request`, use `lifecycle_request` with `"action":"sync"` and update any client tool allowlist. For other unknown tools (`-32602`), refresh the tool list or reconnect.

Pitbox checks `tools/call` arguments against the `inputSchema` from `tools/list` before running a tool. Invalid calls return `isError: true` with a JSON object containing `code`, `message` and `hint` in the result text. Tool argument objects accept only listed fields. Search queries are limited to 1,024 characters, Skill names and target IDs to 100, and request IDs to 128. See [Troubleshooting tool calls](./troubleshooting.md#invalid-mcp-arguments-invalid-arguments).

## Setup per agent

Use [Connect agents: manual entries](../how-to/connect-agents.md#manual-entries) as the single canonical manual setup. `<package>` is the installed package directory (`npm root -g`, then `@pitbox/cli`); `<workspace>` is the separate initialized workspace. It has no `scripts/` folder.

```bash
claude mcp add --scope user pitbox --env PITBOX_ROOT=<workspace> -- node <package>/scripts/mcp-server.mjs
```

For Codex and OpenCode, use the equivalent entries on that page, including `PITBOX_ROOT`. Inside a container, both the package and workspace must be accessible there; configure its client to launch `node <package>/scripts/mcp-server.mjs` with `PITBOX_ROOT` set to that workspace. Requests and proposals need a writable workspace.

## The agent flow (read + write + propose)

Proposal `SKILL.md` frontmatter must be a YAML mapping with a `name` matching the requested Skill and a non-empty string `description`. The separate request description does not replace the Skill's description. Missing, blank or non-string descriptions and malformed frontmatter are rejected before queue files or quota are consumed. Approval revalidates stored drafts with the same rules. Syntax errors report a bounded frontmatter diagnostic; a parsed but different name reports a name mismatch.

```
Local MCP client                         Pitbox checkout in same environment
1. registry_search {query:"pdf"}          <- matching registry skills
2. propose_skill {name, description, agent, files}
                                          -> registry/_requests/prop-*.json
3. Owner: pitbox requests show <id> --diff --json
4. Owner previews requests approve, then applies with --yes --expect PLAN_REF.
   Proposal files are written into the workspace; request status becomes approved.
5. Owner syncs an active skill explicitly if installation is wanted.
```

## Server instructions

On connect, the server sends short instructions to the agent: what the tools read, and that changes go through the `pitbox` CLI or `lifecycle_request`, never by copying or deleting Skill folders. The text holds no `--yes` recipe and stays within a tested size budget. The MCP tools themselves read the registry and queue requests that `pitbox requests approve` applies (request mode); an agent that also has a shell works in assist mode. See the [trust model](../guide/trust-model.md). See [connect your agents](../how-to/connect-agents.md) and [how Pitbox works with agents](../guide/how-pitbox-works-with-agents.md).

The fixed instructions use at most 300 characters. The server can append up to eight active, scan-eligible Skills that are absent from the agent's global Skill folders, with up to 80 description characters per entry and 1,000 characters for the list. Project copies are outside this check. If the client name is unknown, the list includes only Skills absent from all inspected agent folders. Ask the agent to call `registry_search` for Skills beyond the list. Set `preferences.integration.session_reminder=false` to keep just the fixed instructions. Both `initialize` and `server/discover` carry the instructions. The `server/discover` result has private cache scope and a 60-second lifetime because it depends on your registry.

The list header calls the detail tool "the Pitbox tool `skill_detail`" and the overflow line calls search "the Pitbox tool `registry_search`". Hosts can display these tools with a prefix, as in `mcp__pitbox__skill_detail` or `pitbox_skill_detail`.

## Security model

`lifecycle_request` accepts `targets` for every action. Choose an ID from [Install targets](../how-to/install-targets.md). Unsupported IDs return `unknown-target` before a request is queued. Removal (`action: "unsync"`) requires explicit targets, for example:

```json
{"skill":"your-skill","action":"unsync","targets":["pi"],"reason":"Remove only the Pi copy","agent":"your-agent"}
```

Approval guidance names every requested target, with one reviewed removal command per target. Old pending removal requests without targets cannot be approved: ask the agent to re-request with targets, then Reject the old request. No shared-folder target is inferred.

Lifecycle and sync requests share a quota: 5/day per unauthenticated agent label, 20/day globally and 50 pending requests. Configure `preferences.requests.rate_limit_per_agent` and `preferences.requests.rate_limit_global` in workspace settings. The default label is `mcp-agent`. Limits count decided requests for the rest of the UTC day; decisions free pending slots. Concurrent clients share a queue lock; a busy response means retry shortly. Proposal quotas remain separate.

- Local MCP writes request files only through request and proposal tools; read tools leave workspace files unchanged. It does not install or promote Skills itself; `pitbox requests approve` applies a request. Agent and Skill IDs must be bounded kebab-case names; request targets must be an array of at most 16 target IDs. Proposals preserve `files[]` and up to 20 `questions: [{q: "..."}]` objects through approval; unknown file fields and string-only questions are rejected rather than silently rewritten.
- Proposals reject duplicate paths (case-insensitive), `.git`, `skill.yaml`, `node_modules`, traversal and absolute paths before writing or consuming quota. The same rule runs again at approval. Include exactly named `SKILL.md`.
- `agent` is an unauthenticated kebab-case label, not an identity. Changing it cannot bypass the global cap. Daily limits use UTC and include decided proposals; approving or denying a draft frees a pending slot. `preferences.propose.rate_limit_per_agent` defaults to 5 and `preferences.propose.rate_limit_global` to 20; the pending cap is 50. Counts use filenames and file metadata, without reading draft payloads.
- Review third-party content before ingest or installation.
- `mcp-server.mjs` uses stdio only; there is no network listener.

## Environment options

| Env var | Purpose |
|---|---|
| `PITBOX_ROOT` | Override workspace root (auto-resolved otherwise) |

## Related pages

- [Connect agents](../how-to/connect-agents.md) for local setup.
- [Core concepts](../guide/core-concepts.md) for the registry model.
- [JSON contract](./json-contract.md) for CLI output; MCP tool results have their own shapes.

See [Review agent requests](../how-to/review-agent-requests.md) for file application and high-finding overrides.

### Read during a write

During a write, registry status and drift reports can include `stale: true` and `snapshot_age` in milliseconds. A successful `registry_status` response includes `notice: {code: "workspace-busy", message, hint}` alongside usable Skill data. Follow the hint in `notice` and use `operation_running` and `current_operation` to track progress. Search and Pack lists report those fields under `data`.

When a tool returns `isError: true` with `workspace-busy` or `skill-swapping`, the failure is retryable. Follow the hint and retry shortly. For `workspace-busy`, wait for the conflicting operation to finish if it is still running. A Skill interrupted during replacement returns on the next write.
