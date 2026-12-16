# Drift and updates

## Where is a Skill installed, is it current?

```sh
pitbox harness audit
```

Per agent folder it names one state:

| State | Meaning | Next |
|---|---|---|
| in sync | same bytes as the workspace | nothing |
| behind / ahead | the installed version is older / newer | `pitbox sync <name> --target <agent>`, or take the newer copy as below |
| diverged | same version, someone changed the installed files | look at the difference, then keep or discard it |
| missing | declared target without a copy | `pitbox sync <name> --target <agent>` |
| invalid | the folder is not a valid Skill | the hint names the reason |

The audit also estimates, per folder, how many description characters load in every session.

## A changed installed copy

```sh
pitbox diff <name> --target <agent>
```

- Keep the edit: `pitbox update <name> --from <agent>` (or `--from <folder>`). The workspace takes the edit and the other copies follow after a backup, unless you add `--no-sync`.
- Two agents hold different edits: `pitbox update <name>` refuses and prints one `--from <agent>` command per copy. Ask the user which edit to keep.
- Discard the edit: `pitbox sync <name> --target <agent> --replace-divergent`. Pitbox backs up the copy first.

Both print how to restore what they replaced.

## Upstream updates

- Check one: `pitbox update <name> --check`; all: `pitbox update --all --check`. Both only read.
- Apply one: `pitbox update <name>`, preview, then `--yes --expect <plan_ref>`.
- Apply the checked batch using the confirmation line from its preview.

Update applies in a workspace without commits and for Skills Git does not track. It refuses only a tracked Skill with uncommitted changes whose upstream also changed; the message names the file and both ways out. Read it to the user.

An update with a High finding in the new version stops: follow `findings.md`.

## Undo an update

`pitbox update <name> --restore-snapshot` previews the version before the last update. A printed restore command also works.

## Request mode (no shell)

`drift_report` returns the last audit; `drifted_only: true` lists only differences. Ask the owner for a fresh `pitbox harness audit` when it is stale.
