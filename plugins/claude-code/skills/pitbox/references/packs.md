# Packs

A Pack is a named list of workspace Skills that you share as one repository.

## Read

`pitbox pack list`, `pitbox pack show <name> --json`. Over MCP: `pack_list`.

## Curate

```sh
pitbox pack create <name> --members a,b --description "<text>"
pitbox pack update <name> --members a,b,c
pitbox pack delete <name>
```

Each is a preview, then an apply with `--yes --expect <plan_ref>`.

## Export a folder

```sh
pitbox pack export <name> --repo <owner>/<name> --out <dir>
```

Writes a self-contained Skills repository to an empty folder outside the workspace. Over an earlier export, add `--replace`; Pitbox saves the old folder first and prints the restore command. Own Skills are copied; Skills from other Sources stay pinned references unless `--copy-external` comes with a license.

## Publish

1. Ask the user: "private or public?" Use private unless they say public.
2. `pitbox pack publish <name> --repo <owner>/<name>`, plus `--public` only after they said public.
3. Show the preview. A public Pack lists the members it marks shareable. A member marked personal blocks until the user takes it out.
4. Apply with `--yes --expect <plan_ref>`.

Publishing needs `gh auth login` by the user. Never handle tokens, never `git push` and never copy Skill files to a public place yourself.

## Install a published Pack

`pitbox add <owner>/<repo> --install <agents>`, as in `install.md`. In request mode: `lifecycle_request` with `action: "install-source"`.

## Findings

Export and publish stop on High findings: follow `findings.md`.
