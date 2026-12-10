---
title: Review agent requests
description: Inspect proposed files and scan findings, then apply a reviewed Skill proposal.
navigation:
  group: How-To
  order: 50
---

# Review agent requests

Agents submit drafts; the workspace owner decides whether to apply them. Review the complete draft, questions, file differences and static scan findings:

```bash
pitbox requests list --json
pitbox requests show prop-123 --diff --json
pitbox requests approve prop-123 --answers "Reviewed" --require-plan --json
pitbox requests approve prop-123 --answers "Reviewed" --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

Replace the request ID and `PLAN_REF` with your request and the preview's `data.plan_ref`. The preview names every proposed file and its status, the destination and scan results. The ref binds the raw request, decision, answers, reason, findings override and current workspace copy. Changed content requires a fresh review.

Approving `propose_skill` writes the proposed files, rescans and records the decision and operation. A new Skill goes to Inbox under `skills/inbox/<category>/<name>` with generated `skill.yaml` and lifecycle `inbox`. Supported categories are `pm`, `meta`, `business`, `knowledge`, `engineering`, `creative`, `productivity`, `misc`; an absent or unsupported category uses `misc`. Existing Skills are updated in place with lifecycle unchanged, unrelated files preserved and a patch version bump for material changes. Re-proposing identical content keeps the current version, even after the registry has refreshed. Generated frontmatter mirrors do not count as material changes. Approval still records the decision and attribution. Frontmatter mirrors are normalized from the governed manifest. Installed copies stay unchanged. If installations exist, the receipt says: `Installed copies are now older than the workspace; review them under Installations.`

Proposal files require `SKILL.md` with the requested name. Paths must be relative, unique and bounded (at most 30 files, 256 KiB of text per file, within the 1 MiB request limit). Traversal, links and writes to `skill.yaml`, `.git` or `node_modules` are refused. The plan scans the prepared Skill, including retained files and normalized frontmatter.

High scan findings block approval even without strict mode. After reviewing them, record a specific reason on both preview and apply:

```bash
pitbox requests approve prop-123 --allow-findings "Reviewed the documented setup command" --require-plan --json
pitbox requests approve prop-123 --allow-findings "Reviewed the documented setup command" --require-plan --expect PLAN_REF --yes --json # replace PLAN_REF with the value printed above
```

The reason is stored as `findings_override` on the decided request. Static scanning cannot prove a Skill is safe. Deny without writing Skill files with `pitbox requests deny prop-123 --reason "Needs revision" --json`, then confirm its plan.

Lifecycle, sync and remove approvals still record a decision only. Their receipt includes `data.next_command`, for example `pitbox activate your-skill` or `pitbox sync your-skill --target claude-code`. Run and review that command separately. In the Inbox, each approved lifecycle or installation request offers **Review activation**, **Review installation** or **Review removal**. The button opens the normal action preview for that Skill and every requested target. Confirm this second review before anything changes. If an installation request names no targets, choose them in Manage in agents first. Old removal requests without targets cannot be approved. The requesting agent can check the recorded decision with the read-only `request_status` tool; see [MCP tools](../reference/mcp-tools.md#check-a-request-decision).

## Approve an `install-source` request

An agent can ask you to install a published Pack or a whole GitHub Skill library in named agents (`lifecycle_request` with `action: "install-source"`, `source: owner/repo` and explicit targets). Unlike lifecycle requests, approval runs the reviewed `add --install` plan itself:

```bash
pitbox requests show REQUEST_ID
pitbox requests approve REQUEST_ID
pitbox requests approve REQUEST_ID --yes --expect PLAN_REF # replace PLAN_REF with the value printed above
```

In the Inbox, open the request under **Agent requests** and choose **Review installation**. If Skills have High findings, the preview stops and lists each by Skill, rule, file and line. Read them, then either deny the request or approve again with `--accept-findings` (UI: the checkbox *I reviewed these findings and accept them for exactly these files*). A request never carries an acceptance, and a changed source after the preview gives `plan-stale`. See [Install a Skill library](install-a-skill-library.md).

## Troubleshooting

- Removal request without targets: ask the agent to re-request with targets, then Reject the old request. Approval is blocked; Pitbox never guesses a shared folder. Requests with targets show every named agent in the Inbox and their approval guidance.
- Request quota reached: lifecycle and sync requests share daily and pending limits; see [MCP tools](../reference/mcp-tools.md#security-model). Deciding a request frees a pending slot, but does not reset the daily count.

- `scan-high`: review the file/line findings, revise the proposal or record `--allow-findings <reason>`; `--no-strict` alone cannot bypass this block.
- Plan changed: request a fresh preview; do not reuse the old reference.
- Proposal source changed meanwhile: another program changed the selected Skill during approval. No proposal files are written and the request stays pending; inspect the changes and generate a fresh preview. Approval prepares and scans its candidate once while holding the workspace write lock, then rechecks source content, manifest and links before writing. A preview candidate is never reused after releasing its lock.
- Invalid files: fix the draft paths or matching Skill name before retrying. Validation occurs before Skill writes.
- Apply failed: the request remains pending. Existing-file write errors restore prior file bytes; inspect the workspace before retrying. Queue decisions and filesystem writes are separate durable steps, not crash-atomic transactions.

## Related

- [Compare copies](../reference/diff.md)
- [MCP tools](../reference/mcp-tools.md)
- [Security scan](../guide/security-scan.md)
- [JSON contract](../reference/json-contract.md)

In the local UI, Review denial accepts an optional owner reason of up to 1024 characters. The reason is sent with the reviewed denial, so the agent can understand what needs to change. Leaving it blank remains valid. Approved lifecycle and installation requests remain under **Approved, waiting for you** until the CLI reports them completed. Completed approvals and denied requests appear under the collapsed **Done today** list on their decision date; older completed decisions leave the Inbox view.
