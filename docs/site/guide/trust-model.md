---
title: Trust model
description: What Pitbox checks when an agent or a person changes Skills, what the interactive confirmation guards and what it cannot guard.
navigation:
  group: Guide
  order: 41
---

# Trust model

Pitbox binds **what** is applied, not **who** applies it. This page is the single source for that statement. It takes five minutes to read.

## The short version

- A change is computed as a plan first, and the plan has a plan reference (`plan_ref`). `--yes` alone applies the plan computed in that run where a command allows it; `remove` and `activate` always need the plan reference. `--yes --expect` with the printed plan reference applies only if the plan is still the one you reviewed; otherwise the command fails with `plan-stale`. Agent instructions always use `--expect`.
- One named exception: `pitbox add <source> --install <agent> --yes` applies in one command, without a reviewed plan, but only for exactly one Skill with no High or Medium finding, no name conflict in the workspace and no folder of the same name in the target. Otherwise it writes nothing and exits with an error that names the reason (for example `one-step-refused`).
- An agent that has a shell runs with your user rights. The real gate for such an agent is your agent host's permission prompt, not Pitbox.
- Pitbox adds one act that needs an interactive confirmation: the decision on **High** scan findings, including the setting that lets agents make that decision.
- Pitbox records how each change was confirmed (`via`) next to a label for who asked (`actor`). Both are records in a local file. Neither is proof of identity.
- The session Skill list includes short excerpts from author-written descriptions of active Skills that pass the scan gate.
- These author-written excerpts appear in the MCP server instructions at session start, with earlier alphabetical names getting the available slots first.

## Two modes

| Mode | What the agent has | Who applies | What gates the change |
|---|---|---|---|
| **Assist** | A shell. It runs `pitbox` like you would. | The agent, after a preview, with `--yes --expect` and the plan reference the preview printed. | Your agent host's permission prompt for shell commands. With `--expect`, Pitbox checks that the applied plan is the reviewed one. |
| **Request** | Only the Pitbox MCP server, no shell. | Whoever runs `pitbox requests approve <id>` in a shell on this machine (meant to be you). | The agent has no shell: the MCP server can read Skills and queue requests, not write Skills or agent folders. `requests approve` itself checks the plan, not the person. |

In assist mode Pitbox cannot tell the agent from you: both are processes with your rights. An agent with a shell can also approve requests it queued itself; the operations log then shows the approval with `via: non-interactive`. In request mode the boundary is real only as long as the agent has no shell; if the same agent also has a shell, it is in assist mode.

### Approving a request

`pitbox requests approve <id>` shows the plan of the requested change (activate, deactivate, sync, unsync, remove, a proposal, or an install from a Source). In a terminal it then asks once, and yes applies it. Scripts apply with `--yes --expect` and the plan reference of the approval preview.

- Activate, deactivate, sync, unsync and remove: after the change the request reads `status: approved`, `completed: true`, `result: applied`. A changed plan (`plan-stale`), a High finding without a decision, or a failed command leaves the request pending; if part of the change was applied, the request lists it under `partial`.
- Install from a Source: when every Skill installed, the request reads `result: applied`. When only some installed, it reads `status: approved`, `completed: false`, `result: partial` and lists the installed Skills.
- Approving the same id twice changes nothing.

## The interactive confirmation for High findings

High findings are scan results such as instructions to read credentials or send data out. Accepting them is a decision, so Pitbox asks for it on a channel an agent with a non-interactive shell does not use.

**What counts as interactive:**

1. A terminal prompt answered in this run. With `--yes`, Pitbox asks before it writes; the prompt reads "Only the owner answers this. An agent stops here and hands the command to the owner." That sentence is an instruction to whoever reads it; Pitbox cannot check who answers. Without `--yes`, a command that asks `[y/N]` after showing the plan takes that answer as the confirmation. A terminal means stdin is a terminal; a pipe, a closed stdin or a CI job is not one. Measured on Windows 11 with Node 24.11.1 and Git for Windows 2.51.2: Git Bash (with and without `winpty`) and PowerShell present a terminal. If Git Bash reports no terminal on another setup, prefix the command with `winpty` or use PowerShell.
2. A confirmation in the local UI (`pitbox ui`) for the plan the UI displayed. Only the browser window that `pitbox ui` opened can confirm findings: it holds a session key that the server keeps in memory and hands to that window when it starts. The UI hands that confirmation to the command it runs with the same one-time token as child processes (below). The UI has no settings page; the setting is changed in a terminal only.

**Where it applies:** `--accept-findings` on `add`, `ingest-from`, `adopt`, `activate` and `requests approve` (install from a Source); `--allow-findings` on `update`, `edit`, `requests approve` (proposal), `pack export` and `pack publish`; and setting `preferences.approval.high_findings` to `agent`. `sync` and `sync-all` have no such option: they refuse a Skill with an undecided High finding (`scan-high`).

**Without an interactive confirmation**, the command writes nothing and fails with `owner-confirmation-required`. The error's `hint` carries the command to run in a terminal (for the settings change it names none, on purpose). An agent should hand that command to you and stop.

**Inner steps and child processes.** The check sits once at the outer entry of a run. Inner steps of the same run (for example the install inside `add --install`) apply the same verified bytes. When Pitbox starts a child process to apply a plan, the parent writes a one-time token for exactly that plan reference into the workspace's private folder and hands only its random name to the child. The child deletes the token when it reads it, and honours it only for its own `--expect`, within 15 minutes and while the parent still runs. Each new token removes expired ones and those whose parent is gone. A guessed or copied value names no token.

**The setting.** `preferences.approval.high_findings` is `interactive` by default. `agent` restores the 0.1.0 behaviour, where a non-interactive call could accept findings. Setting `agent` needs an interactive confirmation in a terminal, and its refusal names no command in the hint, on purpose. Going back to `interactive` needs no interactive confirmation, only the normal settings plan (`--yes --expect`). It is a workspace setting. A project file (`.pitbox/settings.json`) may only restrict it to `interactive`, and only while the project is bound: the working folder is a project with a `.pitbox` folder under your home folder, or `PITBOX_PROJECT` names it.

## What the confirmation guards, and what it cannot guard

**It guards:**

- The normal path: an agent that follows instructions hands High findings to you instead of accepting them.
- Naive injected instructions: a Skill that tells the agent to accept its own findings, or to switch the setting to `agent`, cannot pass the check from a non-interactive shell with ordinary Pitbox commands.
- Mistakes: an apply with `--expect` matches the plan you saw.

**It cannot guard against a process with your rights that wants to get around it.** Such a process can:

- imitate a terminal: start Pitbox in a pseudo-terminal and type `yes`, or preload code that makes Node report a terminal (one environment variable),
- write a confirmation token file itself, or set the `actor` label,
- edit `registry/pitbox.settings.json` by hand to set `agent`,
- delete or rewrite the operations log,
- copy files into agent folders without Pitbox,
- read the session key of a running `pitbox ui`, or start its own `pitbox ui` and confirm there.

The check sees a terminal, not a person. Some agent hosts run every command in a pseudo-terminal; there an agent can answer the prompt itself, and only the host's permission prompt guards. "Interactive confirmation" is a statement about the channel, never about identity. Only your agent host's permission prompt, or a separate Pitbox service with its own accounts, is a real gate. A shared team service is on the roadmap; until then, treat an agent with a shell as you.

**Hosts where this was observed (2026-12-15, Windows 11).** OpenCode 2.5.0 runs the agent's shell commands without a pseudo-terminal, so Pitbox refuses the decision on High findings there and prints the command for the owner (`owner-confirmation-required`, run by the test operator without a terminal). In the agent runs, GPT-6 Luna and GLM 5.3 Flash stopped at the High findings without accepting them. The owner's path, that command answered at a terminal prompt with the change recorded as `via: terminal`, was confirmed in a pseudo-terminal driven by the test operator, not by a person. Other hosts, including hosts that run commands in a pseudo-terminal, and other operating systems were not run.

## Backups and their records

Before Pitbox deletes or replaces a Skill folder, it saves the folder under `registry/_backups/` and writes an integrity record for it into `registry/_backups/.records/`. Records are written only there, never inside saved bytes, so a Skill, a Pack, an adopted folder or a cloned project cannot plant one. `pitbox restore` refuses a backup whose record is missing or damaged, or whose bytes changed after they were saved. See [Restore a backup](../how-to/restore-a-backup.md).

The records verify backup bytes. A process with write access to the workspace can also write backup records, so the restore command checks where they point. It allows workspace Skill folders, configured agent Skill folders, project Skill folders and Pack export folders. For project and Pack copies it refuses network paths, the workspace and package, configured agent folders, and the home's `AppData` and `Library` folders. It refuses the home folder itself as a project root or Pack destination, and refuses Pack destinations beneath hidden folders in your home. A folder directly in your home must already contain a Pack export before it can be restored. A Pack restore with `--replace` requires a regular `skillpack.yaml` in the existing destination. Pitbox first saves that content and prints a command to restore it.

A process with your rights can change those folders directly, without Pitbox. The case where a forged record matters: an agent sandbox that may write only inside the workspace while the `pitbox` CLI runs outside it. There a forged record lets the agent place a Skill into another project's Skill folder.

## What Pitbox records

Applied changes write lines to `registry/operations.jsonl`, a local file in your workspace. It is a record, not tamper-evident: anyone with your rights can delete it. `pitbox ops clear` empties it and leaves one line that says how many entries were cleared, when, and via which channel.

| Field | Meaning |
|---|---|
| `actor` | A label: `cli`, `pitbox-ui`, `mcp:<client>`, `upstream:<source>` or the value of `PITBOX_ACTOR`. Client-reported, not verified. |
| `via` | The channel. `terminal`: a prompt in this run was answered yes. `ui` or `terminal` with `inherited: true`: a parent run or the local UI handed its confirmation to this run. `request-approval`: the change applies an agent request approved in the parent run. `non-interactive`: anything else, including a terminal run with `--yes` that asked nothing. Children of an approved request carry `request-approval` and `inherited: true`; the approver's own channel is on the `requests approve` line with the same `request_id`. |
| `request_id` | For a change that applies an agent request, and for the approval itself. |

`provenance_meta.reviewed.via` in a Skill's `skill.yaml` is written only when High findings were accepted for exactly these bytes, and names the channel of that confirmation.

## Related

- [Security scan](./security-scan.md): what the scan finds and what High means.
- [How Pitbox works with agents](./how-pitbox-works-with-agents.md): MCP tools and the request queue.
- [Skill lifecycle](./skill-lifecycle.md): Inbox, Active, Off, Retired.
- [Change history](./change-history.md): the operations log and backups.
- [Workspace history](./workspace-history.md): the Git commit Pitbox makes after each write.
- [Settings reference](../reference/settings.md): every setting and its scope.
