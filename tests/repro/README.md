# Scale fixture and opt-in reproductions

Run `npm run --silent fixture:scale` from the source checkout. The workspace holds 200 Active, 320 Inbox and 80 Off Skills, including 10 with High scan findings. Its first home has older and edited copies. The fresh home holds 300 installed Skills awaiting adoption. The regular unit suite compares file hashes across two generated workspaces and both homes.

Paste the printed export block into a fresh Bash shell for a manual CLI session. Uncomment the last four exports to use the fresh agent home. The block configures the offline Node shim, so for a manual UI session start the built server directly with `NITRO_HOST=127.0.0.1 NITRO_PORT=0 node ui/.output/server/index.mjs` and open the printed loopback address. Close the shell and delete the printed temporary base when finished.

Run the separately configured reproductions from the source checkout.

```bash
npm --prefix ui run build
npm run test:repro:scale
npm run test:repro:scale -- -t '#9'
```

All four cases pass. Filter by test name with `-t` to run a single case.

| Case | What it checks |
| --- | --- |
| #3 | Pauses an update after the first fully applied item and checks that progress on stderr reports `done: 1` before stdout receives the final JSON envelope. |
| #5 | Checks registry, search and Skill detail through CLI and MCP during a confirmed update. Each response includes the same active operation and returns within 1.5 s. |
| #6 | Stops the process tree after the first fully applied item. After restart, checks the interrupted operation record, recovery hint, released lock and registry reads. |
| #9 | Runs from the default suite when the UI is built and is required by the scale repro suite. It reviews and applies 320 Inbox Skills through the real routes, checks the combined receipt and the whole-Inbox apply, and verifies the request size limit. |

The update cases use an isolated local Git repository with two changed Active Skills and one unchanged Inbox Skill with recorded upstream provenance. The HTTP cases use a built UI server on an ephemeral loopback port. Each case creates and removes its own temporary workspace and homes.
