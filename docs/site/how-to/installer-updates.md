---
title: Installer updates and Pitbox sync
description: Why Pitbox-managed Skills are refreshed with pitbox sync and not with the skills installer's own update command.
navigation:
  group: How-To
  order: 27
---

# Installer updates and Pitbox sync

Pitbox installs into Claude Code and General agents (`~/.agents/skills`) through the pinned `skills@1.11.0` installer. For each Skill it hands the installer a verified snapshot of the reviewed bytes at `registry/_install-src/<name>` in your workspace. The installer's lock entry points at that snapshot. Pitbox processes the Skills sequentially.

## Use `pitbox sync`, not the installer's update

Refresh a Pitbox-managed Skill with:

```bash
pitbox sync <name> --target <target>
```

Review the plan, then run the apply command it prints (`--yes --expect` with the plan reference).

Use Pitbox to refresh these Skills. With `skills@1.11.0` (checked December 2026), `skills update -g` lists local snapshots as manual updates. The printed `npx skills add <source> -g -y` command leaves destinations and mode to the installer. In testing, it added a shared copy and replaced a Claude Code copy with a link while preserving the reviewed bytes. That shared copy is visible to Codex, Grok Build, OpenCode and Pi. Audit can still report those bytes as in sync.

Also avoid:

- running the external installer while Pitbox syncs;
- installing from a second Pitbox workspace into the same global folders. One workspace manages the global agent folders of a machine; see [Workspaces](../guide/workspaces.md).

## Uninstall and lock entries

When Pitbox removes such a copy, it saves it first and then calls the installer's own remove, so the installer drops its lock entry. If the entry remains, the snapshot stays, so the entry still points at an existing folder with the reviewed bytes. Pitbox never edits the installer's lock file itself.

A copy you adopted from another installer stays under that installer's control. When Pitbox verifies the installer entry, it records a fingerprint (`adopted_installer` in the Skill's provenance) and can refresh the copy locally on `sync`, keeping the entry. `unsync` of an adopted copy can leave its foreign lock entry behind even though the folder is gone; manage that entry with the original installer. If `sync` reports `foreign-installer-entry`, Pitbox could not verify the entry for that target. Review the installation with its original installer, then preview the sync again.

Pitbox can verify matching global lock entries from `skills@1.7.4` and `skills@1.11.0`, as well as entries with a matching Git tree hash. Verification checks the entry against the installed Skill using a supported format. When the entry is missing a usable digest, uses an unsupported format or no longer matches the copy, adoption can still stage the local files for review. If a later sync would replace the copy, it skips the target with `foreign-installer-entry`.

Even an unchanged `skills@1.11.0` copy can fail verification if it contains files in `node_modules`, a `.pyc` file outside excluded directories or a file larger than 1 MiB. The installer can include these in its digest. Pitbox skips the first two when it copies the Skill for review and limits each file it reads for the digest to 1 MiB.

## What is copied

Pitbox copies a Skill's files without management files: `skill.yaml`, `metadata.json`, `.gitkeep`, `.git`, `node_modules`, `__pycache__`, `__pypackages__` and `*.pyc` at any depth are neither copied nor compared. A copy installed by 0.1.0 that still holds `skill.yaml` audits as in sync.

## Raise the pin for a release

1. Download the current and proposed public npm tarballs with `npm pack skills@<version> --ignore-scripts`. Unpack each into its own scratch directory. Compare the supported flags, destinations, Node requirement, lock fields, removal behavior and local-source network paths.
2. Set the exact `devDependencies.skills` version in `package.json` and regenerate `package-lock.json`. Review the diff for unrelated changes. Run `npm ci` and `npm ls skills tar yaml nostics --all` to check the repository dependency tree and its overrides. In a separate, empty scratch directory, audit a fresh install to check what the installer resolves independently of the Pitbox lockfile. Substitute the current and proposed versions for `<pin>` in separate directories and record both results.

   ```bash
   npm init -y
   npm install --save-exact 'skills@<pin>' --ignore-scripts
   npm ls skills tar yaml nostics --all
   npm audit
   ```
3. Use a disposable workspace, home and npm cache for real-installer tests. Run local add and remove through the Pitbox resolver with network monitoring or blocking. Pitbox sets `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1`, and sends `--no-config` on managed add and remove so upstream YAML defaults cannot change the approved operation. npm may still access its configured registry when resolving the package.
4. Run `npx vitest run tests/installer-pin.test.mjs tests/install-resolver.test.mjs tests/real-deactivation.test.mjs tests/real-harness-installer.test.mjs` and the [release checks](./release-to-npm.md). Check each surviving installer lock source against the reviewed bytes and compare foreign entries by field and value. Compare cold-cache and warm-cache sync times with the prior release.

## Cost

Sync makes one installer call per Skill in each target batch and shows progress per Skill. For 1, 10 and 40 Skills, the warm-cache medians for `sync-all --target agents` on Windows 11 with Node 24.11.1 and `skills@1.11.0` were 5.3, 14.5 and 39.5 seconds over three samples. In a separate warm-cache measurement, selecting both General agents and Claude Code took 6.1, 22.9 and 67.6 seconds.

## Related

- [Sync Skills](./sync-skills.md)
- [Install targets](./install-targets.md)
- [Restore a backup](./restore-a-backup.md)
- [Source provenance](../reference/source-provenance.md)
- [Troubleshooting](./troubleshoot.md)
