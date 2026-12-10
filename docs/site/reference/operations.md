---
title: Operation status and progress
description: Follow confirmed Skill batches and recover their last saved progress.
navigation:
  group: Reference
  order: 25
---

Run `pitbox status` for a summary above the Skill table. The CLI with `--json` returns the two operation fields in `data`. The local UI server returns them directly at `GET /api/operations`. Agents can read them with `registry_status`. Either field can be null.

Update all, batch activation, bulk sync, bulk adoption and batch removal track confirmed work. Add `--progress jsonl` to stream one JSON object per line to stderr. Stdout carries the regular final output, either a JSON envelope with `--json` or human-readable text. Single-Skill routes reject the progress flag. If a checkpoint cannot be saved, stderr carries one warning as JSON and the batch continues.

```sh
pitbox activate your-skill your-helper --json
# replace PLAN_REF with the value printed above
pitbox activate your-skill your-helper --yes --expect PLAN_REF --json --progress jsonl
```

| Field | Meaning |
| --- | --- |
| `version` | Operation record format. The current version is `1`. |
| `id` | Operation ID. |
| `kind` | CLI batch route. |
| `label` | Human-readable action name, ready to display. Display the count separately using `done` and `total`. |
| `source` | Where the action started, such as `cli` or `ui`. |
| `started_at`, `finished_at` | ISO timestamps. The finish time is present when the writer records a result. |
| `phase` | `applying` or `finished`. |
| `done`, `total` | Processed and planned units. Bulk sync counts installation batches. |
| `done_items` | Unique Skill names with successful work in this operation. |
| `eta_seconds` | Estimated time remaining in seconds, or null until measurable. |
| `current_item` | Skill name or installation target being processed, or null. |
| `status` | `running`, `succeeded`, `partial`, `failed`, `interrupted` or `cancelled`. |
| `errors` | Item diagnostics with a reason, hint and code when available. |
| `remaining_items`, `skipped_items` | Names of items still to be attempted or skipped at the saved checkpoint. |
| `completed_installations`, `remaining_installations` | Sync results by Skill and agent target. |
| `planned_items`, `planned_targets` | Reviewed selection used to open a fresh recovery review. |
| `cancel_requested` | On a running operation, indicates whether cancellation has been requested. |
| `receipt` | Saved batch receipt ID, if the batch route has a receipt. |
| `recovery_command`, `recovery_hint` | The safe command and guidance for a batch that was cancelled, interrupted or ended with errors. |

Example JSONL checkpoint:

```json
{"current_operation":{"version":1,"id":"b4b1d5ca-01d5-40be-aaa7-6aa3a17e2305","kind":"update --all","label":"Update Skills","source":"ui","started_at":"2026-01-14T09:00:00.000Z","phase":"applying","done":1,"total":2,"done_items":["your-skill"],"eta_seconds":3,"current_item":"your-helper","status":"running","receipt":null},"last_operation":null}
```

If a request returns `workspace-busy`, its message names the operation holding the workspace and shows its progress, initiator, elapsed time, and estimated time remaining. The estimate can be unknown before the first completed item. The CLI, web API and MCP use the same message. Their hints point to `pitbox status`, the operations indicator and `registry_status` respectively. The diagnostic includes `current_operation` with `id`, `label`, `done`, `total`, `eta_seconds`, `source` and `started_at`. If no checkpoint exists, the message says progress is unknown and `current_operation` is null. A stale lock whose local owner is gone can be cleared on retry after five minutes. MCP lifecycle requests and Skill proposals can still be queued for approval during a write.

During a write, a successful MCP `registry_status` response carries the busy message and hint under [`notice`](mcp-tools.md#read-during-a-write).

Closing the browser leaves the command running. In [Operations](../guide/operation-center.md), use **Cancel operation** to stop at the next item boundary. The local app sends `POST /api/operations/cancel` with the running operation ID in a JSON body such as `{"id":"b4b1d5ca-01d5-40be-aaa7-6aa3a17e2305"}`. The response `{"requested":true}` confirms that the request was saved. Follow the operation record for the final outcome. A failed item takes precedence over cancellation. A request received during the final item does not change a successful result. A cancelled batch update, sync or activation exits with code 1. With `--json`, its result has `data.cancelled: true`, and items still to be attempted have status `not-run`. If the process ends before saving a result, Pitbox reports the saved checkpoint as interrupted. Completed items are kept. Plain status lists up to five completed Skill names and shows the remaining count. Pitbox retains the ten most recent operation records locally.

- [Commands](commands.md)
- [MCP tools](mcp-tools.md)
- [Troubleshooting](../how-to/troubleshoot.md#interrupted-operation)
