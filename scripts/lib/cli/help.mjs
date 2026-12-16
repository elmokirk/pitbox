import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {envelope,emit} from '../json-envelope.mjs';
import {HARNESS_PATHS} from '../harness-paths.mjs';
import {report} from './core.mjs';

const harnessLabels=['claude-code','codex','cursor','opencode','pi'].map(id=>HARNESS_PATHS[id].label);

const packageVersion=JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../package.json',import.meta.url)),'utf8')).version;

// Stability tier per routed top-level command (tests/command-tiers.test.mjs keeps it complete).
// stable: compatibility promise; advanced: supported, may change in any release; experimental: may change or go.
export const COMMAND_TIERS={
  edit:'advanced',
  ui:'advanced',
  init:'stable','ingest-from':'stable',validate:'stable',sync:'stable',status:'stable',doctor:'stable',
  add:'stable',remove:'stable',restore:'stable',inbox:'stable',project:'advanced',
  scan:'advanced',
  lab:'experimental',
  activate:'advanced',adopt:'advanced',audit:'advanced',connect:'stable',deactivate:'advanced',
  'deactivate-selected':'advanced','diff':'stable','duplicate-audit':'advanced',export:'advanced',
  harness:'stable',help:'advanced','metadata-sync':'advanced',
  ops:'advanced',pack:'advanced',provenance:'advanced','publish-audit':'advanced',
  registry:'advanced',requests:'advanced',search:'advanced',settings:'advanced','skill-file':'advanced',
  'skill-files':'advanced','sync-all':'advanced','trigger-audit':'advanced',update:'stable',version:'advanced'
};

// Routed but kept out of --help (not part of the public surface).
export const HIDDEN_COMMANDS=new Set(['lab','export','audit','publish-audit']);

const HELP_SECTIONS={
  'Get started':[
    ['init [path]','Create a new Git-versioned workspace with an example skill'],
    ['ui [--port <number>] [--no-open]','Open the local browser UI for this workspace']
  ],
  'Find & inspect':[
    ['skill-files <name>','List the files of a Skill folder'],
    ['skill-file <name> --file <relative-path>','Read bounded text or recognized image bytes'],
    ['search <query>','Find governed skills by name or topic'],
    ['duplicate-audit','Review exact normalized content duplicates and shared sources'],
    ['trigger-audit','Find Skills whose descriptions and triggers overlap'],
    ['status','List governed skills with version and lifecycle (including staged Skills)'],
    ['inbox','Review staged Skills and pending requests'],
    ['validate','Check workspace metadata'],
    ['scan <skill>|--all','Scan local Skill bytes and record hashes; never installs or executes'],
    ['harness audit','See installed skills and drift'],
    ['diff <name> --target <id>|--path <folder>','Compare the workspace copy with an installed copy, file by file'],
    ['doctor','Check the workspace, Node, Git and the installer pin']
  ],
  'Bring in & update':[
    ['edit <name> --file <path> --content-file <file>','Review a local text edit, scan and patch version; --description edits the trigger'],
    ['ingest-from <source> [--skill <name>] [--rename <name>]','Stage a repository, skills.sh URL, folder, ZIP or .skill'],
    ['add <owner>/<repo>[/<skill>] [--skill <name>] [--rename <name>] [--install <targets|default>]','Stage Skills; optionally activate and install in the same run'],
    ['adopt [name]|--all|--path <folder>','Review installed Skills, stage them, or register active with --activate'],
    ['update <name>|--all','Preview an upstream update for one or all governed skills']
  ],
  'Install & manage':[
    ['sync [name]','Choose skills and harness targets in a terminal'],
    ['sync-all [--target id]','Preview/run a batch; --skills or --source scopes the Skills'],
    ['deactivate-selected --skills a,b','Turn off selected Skills (uninstall); --harness scopes folders; receipts support resume'],
    ['activate <name>','Review activation for one or more names, or use --source <id> or --clean-inbox'],
    ['pack list|show|create|update|delete','Curate private explicit Pack members'],
    ['pack export <name> --repo <owner>/<name> --out <dir>',
      'Generate a self-contained Skills repository and Claude marketplace; --out is optional, --replace overwrites an earlier export '+
        'after a backup'],
    ['pack publish <name> --repo <owner>/<name> [--public]','Publish a Pack as its own repository; private unless --public'],
    ['requests list','List pending agent requests and proposals'],
    ['requests show <id> [--diff]','Read full local draft; --diff compares proposed files with the workspace copy'],
    ['requests approve|deny <id>',
      'Approve shows the plan of the requested change and applies it in the same step; deny records the decision'],
    ['harness sync','Preview/align installed harness skills'],
    ['deactivate <name>','Uninstall and turn off the skill; it stays in the workspace'],
    ['remove <name...>|--source <owner/repo>',
      'Back up, uninstall managed copies (--keep-installed keeps them), delete the workspace folder; prints the restore command'],
    ['restore <backup> [--replace]',
      'Put a backup that Pitbox printed back at its original path; --replace saves the current content first'],
    ['project install <name...>|--source <owner/repo>',
      'Copy active Skills from the workspace into the current project (.claude/skills, .agents/skills)'],
    ['project status','Check the Skills in the current project against the workspace'],
    ['project remove <name...>','Delete project copies; the workspace Skills stay']
  ],
  'Inspect & maintain':[
    ['registry check','Verify generated registry'],
    ['provenance set <name> --publication eligible | --labels-map <json> | --labels-map-file <path>','Preview publication eligibility, or tags per Skill as {"name":["tag"]}; apply with --yes --expect <plan_ref>'],
    ['publish-audit <name>','Check publication and privacy blockers for a Skill'],
    ['registry build','Regenerate registry projections'],
    ['ops log [n]','Show recent operations'],
    ['ops show <op>','Read the stored result for an operation ID'],
    ['provenance list|set [name]','Inspect or set Skill provenance after review'],
    ['settings show|set <key> <value>','Inspect or change supported workspace preferences'],
    ['metadata-sync <name>|--all','Preview and synchronize manifest metadata'],
    ['help [command]|all','Show usage and behavior of one command; help all lists every command'],
    ['version','Print the installed Pitbox version'],
    ['connect <client>','Preview/register the Pitbox MCP server for claude-code, codex or opencode']
  ]
};

const HELP_DETAILS={
  registry:[
    'pitbox registry build [--json]',
    'Review projection PLAN lines, then copy the final Next command with --yes --expect <plan_ref>. A successful redirected preview exits 0 without writes.',
    'pitbox registry check verifies freshness; registry report --all shows every installation row or JSON tag.'
  ],
  activate:[
    'pitbox activate <name> --json',
    'pitbox activate <name> --yes --expect <plan_ref>',
    'pitbox activate <name...> --json',
    'pitbox activate <name...> --yes --expect <plan_ref>',
    'pitbox activate --source <source_id|owner/repo> --json',
    'pitbox activate --source <source_id|owner/repo> --yes --expect <plan_ref>',
    'pitbox activate --clean-inbox --json',
    'pitbox activate --clean-inbox --yes --expect <plan_ref>',
    '--clean-inbox takes clean Inbox Skills of every Source; the preview prints one SOURCE line per Source and the plan reference binds that list.',
    'pitbox activate --status <run_id> --json',
    'pitbox activate <name...> --accept-findings [--yes --expect <plan_ref>]',
    '--accept-findings lists the High findings of the named Skills and, on apply, records your acceptance for exactly these bytes.',
    '--source takes every Inbox root of one Source (source_id from pitbox status --json, or owner/repo). A changed member list after the preview is plan-stale.',
    'Review the preview and use its data.plan_ref to apply. --require-plan is not supported. Activation does not install the Skill.'
  ],
  edit:[
    'pitbox edit <name> --file <relative-path> --content-file <file> [--json]',
    'pitbox edit <name> --description <text> [--json]',
    'Preview the diff, scan and patch version. Save with --yes --expect <plan_ref>; --require-plan requires --json.',
    'Only existing regular unlinked text files up to 256 KiB can be edited; manifest name and lifecycle must remain unchanged.',
    'High findings block unless --allow-findings <reason> is reviewed. Lifecycle stays unchanged; sync is a separate reviewed action.'
  ],
  harness:[
    'pitbox harness audit [--all] [--skill <name>] [--json]',
    '--skill reads one Skill without writing the global audit snapshot.',
    'pitbox harness sync [--target <harness>] [--skill <name>] [--strict|--no-strict] [--json] [--yes --expect <plan_ref>]',
    'Scan current Skills before aligning installations. Apply blocks unaccepted High findings; --strict also requires current scan receipts.',
    '--no-strict overrides preferences.scan.strict. JSON previews and apply results include scan warnings.',
    'Audit COVERAGE counts physical declared targets (shared agents counts once); DRIFT shows content or version differences.',
    'partial: installed in some declared targets; registry-only: no managed installation; ungoverned: not in the workspace.'
  ],
  scan:[
    'pitbox scan <skill>|--all [--strict|--no-strict] [--severity high|medium|low] [--sort severity|name|path] [--json]',
    'Print static findings and record current content hashes in private registry/scan-state.json. Source files stay untouched.',
    '--strict blocks high findings, exits non-zero and records no hashes when blocked. --no-strict overrides preferences.scan.strict (default false).',
    'Review findings before ingest, adopt, update or proposal approval; the scan is a tripwire, not a sandbox.'
  ],
  pack:[
    'pitbox pack export <name> --repo <owner>/<name> [--out <dir>] [--replace] [--owner <name>] [--license <file>] [--copy-external] '+
      '[--allow-findings <reason>] [--deny-terms <file>] [--check] [--json]',
    'In a TTY, omitted --repo or --out prompts for values, previews, then asks to apply. --json never prompts; without --out it writes a managed Pitbox folder outside the workspace.',
    'Preview an audited, scanned self-contained Pack. Apply to an empty outside directory with --yes --expect <plan_ref>.',
    'Own Skills are copied. External Skills stay pinned references unless --copy-external is given with a LICENSE; a Pack of only references is valid and installs through pitbox add <owner>/<repo>. The preview lists each member as copied or referenced with the reason. --check compares generated files without writing.',
    'pitbox pack publish <name> --repo <owner>/<name> [--host github] [--public] [--license <file>] [--copy-external] [--allow-findings <reason>] [--deny-terms <file>] [--json]',
    'Exports the Pack to a managed Git folder, commits, then creates the repository with gh (first publish) or pushes a new commit. Private by default; --public is explicit and shown as PUBLIC.',
    'Export and publish mark members shareable (publication: eligible) as listed under "Will mark as shareable"; members marked personal block.',
    'Apply with --yes --expect <plan_ref>; the reference binds the tree hash, host, repository and visibility. Needs gh signed in (gh auth login); Pitbox never reads or stores tokens. Ask the owner "private or public?" before publishing.',
    'pitbox pack create <name> --members a,b [--description <text>] [--json] [--yes --expect <plan_ref>]',
    'pack list|show|update|delete read and curate the workspace Pack definitions; pack list prints text, --json for machines.'
  ],
  add:[
    'pitbox add <source> [--skill <name> | -s <name>] [--rename <name>] [--install <targets|default>] [--accept-findings] [--strict] [--json] [--yes --expect <plan_ref>]',
    'Alias for ingest-from: owner/repo/skill selects the same Skill as --skill; conflicting selections are refused. Use a GitHub tree URL for deeper paths. JSON and non-terminal calls stage only unless --install is given.',
    'In a terminal, add offers activation and the existing sync target picker after staging (default yes). Decline to see the activate and sync commands for later.',
    'A source without a root SKILL.md stages each Skill separately; all share one Source key (source_id). A root SKILL.md with nested Skills stages one Bundle.',
    '--install claude-code,agents reviews stage, activate and sync together; --install default uses enabled workspace targets. A value is required. Apply with --yes --expect <plan_ref>.',
    'Without --accept-findings, --install marks Skills with High findings will_skip: scan-high; they stay in the Inbox and a partial apply exits 1.',
    'One step: with exactly one Skill, an explicit --install target, no name conflict, no High or Medium finding and no '+
      '--require-plan, add <source> --install <target> --yes plans and applies at once; otherwise it returns the preview with the '+
        'reason and writes nothing. A given --expect is always checked.',
    '--accept-findings lists every High finding (rule, file, line) and, on the reviewed apply, records your acceptance for exactly '+
      'these bytes. It needs the owner\'s interactive confirmation (terminal prompt or UI); a non-interactive call fails with '+
        'owner-confirmation-required and names the command in its hint.',
    'Activation and installation block unaccepted High findings. Success names the written workspace root and the agent folders it installed into.'
  ],
  provenance:[
    'pitbox provenance set <name> --publication eligible --json',
    'Review privacy first. Apply the preview with --yes --expect <plan_ref> (--json is optional on confirmation). This does not change privacy flags.',
    'Other provenance fields include --layer, --origin, --handle, --url and --ref.'
  ],
  ui:[
    'pitbox ui [--port <1-65535>] [--no-open]',
    'Starts the built UI at 127.0.0.1 on a free port, prints the URL and opens your browser.',
    'Uses PITBOX_ROOT or the nearest product: pitbox workspace marker. Ctrl+C stops the server.',
    'Only --host 127.0.0.1 is accepted. Use --no-open on a headless machine.'
  ],
  init:[
    'pitbox init [path] [--adopt all|none] [--json] [--yes --expect <plan_ref>]',
    'Creates skills folders, registry/skills.yaml, REPO_MAP.md, settings, .gitignore and the example pitbox '+
      'skill, then runs git init. Writes nothing into any harness.',
    'Without a path the default is ~/pitbox (editable in a terminal). Without --yes it '+
      'previews (and asks in a terminal). A non-empty folder is refused unless it already is a workspace, '+
      'which is reported unchanged.',
    'In a terminal it ends by offering to stage every installed Skill at once; scripts pass --adopt all '+
      '(stage all after the same review) or --adopt none (default). --json never prompts.'
  ],
  status:['pitbox status [--all] [--json]', 'Use --all for every Skill and validation error.'],
  doctor:[
    'pitbox doctor [--verbose] [--check-updates] [--json]',
    '--verbose includes passing checks and individual validation findings.',
    'Checks the workspace and local tools without network access by default.',
    '--check-updates queries npm latest for the installer pin. The pin moves with Pitbox releases; update Pitbox when behind.'
  ],
  'skill-files':[
    'pitbox skill-files <name> [--json]',
    'Read-only canonical bundle tree; at most 512 files and depth 8. Partial trees report truncation and '+
      'warnings; links and junctions are blocked.'
  ],
  'skill-file':[
    'pitbox skill-file <name> --file <relative-path> [--json]',
    'Read-only canonical bundle preview. UTF-8 text is capped at 256 KiB; PNG/JPEG/WebP/GIF images at 1 '+
      'MiB with matching signatures. HTML/SVG/code are escaped source only; unsupported files have a '+
      'reason.'
  ],
  sync:[
    'pitbox sync [name] [--target <harness,...>] [--json] [--yes]',
    'In a terminal, search and select active skills and compatible targets. v0.1 always installs with --copy; native linking follows in v0.2.',
    'For a local UI: preview with --require-plan --json; execute with --require-plan --expect '+
      '<data.plan_ref> --yes --json.',
    'Targets: claude-code, agents, pi, opencode, cursor (Grok Build). Own folders appear when their harness config folder exists; a missing one fails with its folder name. Codex maps to agents; grok-build maps to cursor.',
    '--replace-divergent previews in text or JSON and requires --expect on apply; it backs up the installed copy before replacement.',
    'Sync warns on missing or changed scan hashes. --strict blocks those cases. Installation always blocks unaccepted High findings. Run pitbox scan <skill> after reviewing edits.'
  ],
  deactivate:[
    'pitbox deactivate <name> [--harness <id|agents>] [--json]',
    'For a local UI: preview with --require-plan --json; execute with --require-plan --expect '+
      '<data.plan_ref> --yes --json. Divergent copies block removal; the refusal lists paths and safe next steps.'
  ],
  'ingest-from':[
    'pitbox ingest-from <source> [--skill <name> | -s <name>] [--rename <name>] [--category X] [--json]',
    'For a local UI: preview with --require-plan --json; execute with --require-plan --expect '+
      '<data.plan_ref> --yes --json. Fetched source must still match.',
    'Every imported Skill is scanned. --strict blocks unaccepted High findings and collisions. --accept-findings records a reviewed Inbox acceptance.'
  ],
  adopt:[
    'pitbox adopt [--verbose] [--json]',
    'Lists installed Skills. Use --verbose to show every candidate.',
    'pitbox adopt <installed-name> [--activate] [--json]',
    'pitbox adopt --path <folder> [--activate] [--json]',
    '--activate registers the Skill as active and keeps the source untouched. High findings block. Preview first, then apply with --yes --expect <plan_ref>.',
    'pitbox adopt --all [--json]: preview staging every ungoverned installed Skill (inbox); byte-identical '+
      'same-name copies collapse to one, divergent copies are skipped with a choose-one hint, and at most 500 Skills stage per run.',
    'For a local UI: preview with --require-plan --json; execute with --require-plan --expect '+
      '<data.plan_ref> --yes --json.',
    'Use --accept-findings on the preview and reviewed apply to record explicit acceptance for Inbox import. --strict otherwise blocks High findings.'
  ],
  requests:[
    'pitbox requests show <id> [--diff] --json',
    'pitbox requests approve|deny <id> [--answers a,b] [--reason X] [--allow-findings <reason>] [--accept-findings] [--json]',
    'For a local UI: preview with --require-plan --json; execute with --require-plan --expect '+
      '<data.plan_ref> --yes --json.',
    '--diff on show compares the proposed files with the Skill\'s current workspace copy (all added for a new Skill).',
    'Approval scans proposal files or the current sync-request Skill first. Approving a proposal writes its files into '+
      'the Skill (new Skills stage as inbox); a high scan finding blocks the apply unless --allow-findings records a reason. '+
      'An install-source request runs the reviewed add <source> --install <targets> plan on approval; High findings block until you approve with --accept-findings. '+
      'Approving an activate, deactivate, sync, unsync or remove request shows the plan of that change and applies it in the same step; '+
      'the request then reads completed: true, result: applied. Scripts apply with --yes --expect <plan_ref>. --strict also blocks '+
        'missing/stale sync-request receipts.',
    '--accept-findings and --allow-findings need the owner\'s interactive confirmation; see owner-confirmation-required.'
  ],
  diff:[
    'pitbox diff <name> --target <target> [--json]',
    'pitbox diff <name> --path <installed-folder> [--json]',
    'Read-only comparison of the workspace copy with an installed copy; targets resolve to the install folders '+
      'known to harness audit (claude-code, agents and the rest).',
    'Per file: status (added/removed/changed/same), lines added and removed, both mtimes and unified hunks of at '+
      'most 400 lines per text file. Binary files are listed without hunks; the total hunk output is bounded to 512 KiB. '+
      'The header shows both locations, which side is newer by mtime and the total changed lines.'
  ],
  project:[
    'pitbox project install <name...> [--target claude-code,agents] [--project-dir <dir>] [--replace] [--json]',
    'pitbox project install --source <owner/repo|GitHub URL|source-id> [--target <t>] [--json]',
    'pitbox project status [--project-dir <dir>] [--json]',
    'pitbox project remove <name...> [--target <t>] [--project-dir <dir>] [--force] [--json]',
    'Copies Active Skills from the workspace into the project: Claude Code reads .claude/skills, '+
      'Codex, OpenCode, Pi and Grok Build read .agents/skills (codex, opencode, pi and grok-build map to agents). '+
      'The project is the Git top level of the current folder or --project-dir, or that folder itself without Git. Without --target, existing agent folders, '+
      'CLAUDE.md or AGENTS.md decide. Preview first, then apply with --yes --expect <plan_ref>.',
    'A copy that differs from the workspace is replaced only with --replace and removed only with --force; both keep a backup '+
      'under registry/_backups. Copies never contain skill.yaml. status reports current, differs, not-in-pitbox or invalid with the next command.'
  ],
  remove:[
    'pitbox remove <name...> [--keep-installed] [--json]',
    'pitbox remove --source <owner/repo|GitHub URL|source-id> [--json]',
    'Preview first, then apply with --yes --expect <plan_ref>. One plan uninstalls every managed copy, deletes the workspace folder '+
      'under skills/ and drops the Skills from Packs; an emptied Pack stays with a warning.',
    'Each deleted folder is backed up first; the output names the backup and the restore command (data.restore[]). '+
      '--keep-installed removes only the workspace Skill and leaves the agent copies. Project copies may remain.',
    'A Bundle member is removed with its Bundle root. Copies that differ from the workspace, links and junctions block the plan.'
  ],
  restore:[
    'pitbox restore <backup> [--replace] [--json] [--yes --expect <plan_ref>]',
    'Puts the saved bytes of a backup that Pitbox printed back at their original path. Preview first, then apply.',
    'If the original path holds other content, restore refuses and names --replace, which saves the current content first. A backup '+
      'that fails its integrity check is refused.'
  ],
  settings:[
    'pitbox settings show [--effective] [--json]',
    'pitbox settings set <key> <value> [--check] [--json]',
    'preferences.history.auto_commit (true for new workspaces): one Git commit per command that writes Skill bytes.',
    'preferences.approval.high_findings: interactive (default) or agent; a project file may only restrict it.',
    'preferences.integration.session_reminder: the short registry reminder at agent session start.'
  ],
  'deactivate-selected':[
    'pitbox deactivate-selected --skills <name,...> [--harness <target,...>] [--json]',
    'Preview first, then apply with --yes --expect <plan_ref>. --harness accepts active, staged or turned-off Skills and keeps lifecycle unchanged; omit it for active-only global deactivation.',
    '--status <run-id> reads the receipt; --resume <run-id> retries pending Skills with the original target scope.'
  ],
  'sync-all':[
    'pitbox sync-all [--skills <name,...> | --source <source_id|owner/repo>] [--target <harness,...>] [--json] [--yes]',
    'Selected skills require --expect <data.plan_ref> on initial execution. --source selects every Active Skill of one Source; installer batches hold at most 100 names.',
    '--status <run-id> reads a local receipt; --resume <run-id> retries incomplete batches.',
    'Installation blocks unaccepted High findings. --strict also checks for missing or changed scan hashes.'
  ],
  update:[
    'Preview prints source path, changed files, a short SKILL.md diff and workspace-newer or content-diverged warnings; '
      +'every installed-copy apply requires --yes --expect <data.plan_ref>. When two agents hold different edits, '
      +'keep one with --from <target id>.',
    'Keep an edited installed copy with --from <target id> (claude-code, agents, ...) or --from <folder>; '
      +'--no-sync leaves the other copies. Lifecycle stays unchanged.',
    'pitbox update <name> [--from <source>] [--check] [--json] [--yes --expect <plan_ref>]',
    '--check only reads: it runs on uncommitted changes and warns that the apply will refuse them.',
    'pitbox update <name> --restore-snapshot [--force] --json previews a snapshot and plan_ref; non-interactive restore requires --yes --expect <plan_ref>.',
    'pitbox update --all --check --json compares GitHub sources without updating.',
    'pitbox update --all --yes --expect <plan_ref> applies the checked batch. Pass --no-sync on both check and apply to leave installed copies for later review.',
    'Batch high findings block before any updates unless --allow-findings <review-reason> is supplied on both check and apply.',
    'See docs/site/reference/update-all.md for batch scope and recovery.',
    'Strict mode blocks High findings before the workspace update. Re-sync always blocks unaccepted High findings. --no-strict overrides the workspace setting.'
  ],
  search:[
    'pitbox search <query> [--k N] [--all] [--layer <layer>] [--json]',
    '--all includes Inbox and retired Skills and lists every matching ungoverned installation.'
  ],
  'duplicate-audit':[
    'pitbox duplicate-audit [--json]',
    'Read-only. Exact normalized body/reference matches are separate from shared upstream source hints; '+
      'nothing is deleted.'
  ],
  'audit report':[
    'pitbox audit report --out <file> [--json] [--yes]',
    'Always requires --out. Without --yes the command previews the plan (and data with --json) and writes '+
      'nothing; --yes writes the deterministic HTML report. Output stays inside the workspace root.'
  ],
  export:[
    'pitbox export product --out <dir> [--deny-terms <file>] [--json] [--yes]',
    'Copies only the files listed in export-allowlist.txt (tracked by Git) into an empty directory outside '+
      'the source repository, without Git history, then leak-scans the result. Without --yes it previews.',
    'Any leak finding (instance path, home path, e-mail, secret, deny term) fails the export and leaves '+
      'nothing behind. Deny terms come from --deny-terms <file> or private/local/export-deny-terms.txt.'
  ],
  connect:[
    'pitbox connect <claude-code|codex|opencode> [--project] [--plugin] [--json] [--yes]',
    '--plugin: OpenCode native plugin file, preview first; refuses different existing files.',
    'Without --yes it previews the config target and entry text and writes nothing; --yes backs up an '+
      'existing config and atomically merges a non-conflicting entry.',
    'An exact existing entry reports already configured without writing; conflicting entries and linked '+
      'paths are rejected.',
    'Claude Code checks claude mcp get pitbox, then uses claude mcp add --scope user; without Claude on PATH it prints the command. --project selects .mcp.json instead. Codex uses the owner home config; OpenCode uses the project '+
      'config or an existing global config. --yes evaluates a fresh plan; it is not bound to a prior '+
      'preview token.'
  ]
};

export function printHelp(command,asJson=false){
  const scanHelp='Scan output: --severity high|medium|low (default high; includes levels above), --sort severity|name|path. JSON reports suppressed counts; gates still inspect all findings.';
  if(['scan','adopt','ingest-from','add','update','sync','sync-all','harness','pack'].includes(command)&&!HELP_DETAILS[command].some(line=>line.endsWith(scanHelp)))HELP_DETAILS[command].push(({'harness':'harness sync only: ', 'pack':'pack export only: '}[command]||'')+scanHelp);
  // pitbox --help lists the stable commands; pitbox help all lists every command; pitbox help <command> one.
  const all=command==='all';
  const top=name=>name.split(/\s|\[/)[0];
  const matches=([name])=>all||(command?top(name)===command:COMMAND_TIERS[top(name)]==='stable'||top(name)==='help');
  const sections=Object.entries(HELP_SECTIONS)
    .map(([group,commands])=>({group,commands:commands.filter(matches)}))
    .filter(section=>section.commands.length);
  if(asJson){
    const tiers=Object.fromEntries(Object.entries(COMMAND_TIERS).filter(([name])=>!HIDDEN_COMMANDS.has(name)));
    emit(envelope({command:'help',data:{bin:'pitbox',harnesses:harnessLabels,scope:'global skill sync, plus project installs from your workspace (pitbox project)',sections,tiers,details:HELP_DETAILS[command]||[]}}));
    return;
  }
  const width=Math.max(40,Math.min(120,Number(process.env.COLUMNS)||process.stdout.columns||100));
  const syntaxWidth=Math.min(36,Math.floor(width*0.4),Math.max(24,...sections.flatMap(section=>section.commands.map(([syntax])=>syntax.length))));
  const wrap=(description,indent)=>{
    let line=' '.repeat(indent);
    const result=[];
    for(let word of description.split(/\s+/)){
      if(line.trim()&&line.length+word.length+1>width){result.push(line);line=' '.repeat(indent);}
      while(word.length>width-indent){
        result.push(' '.repeat(indent)+word.slice(0,width-indent));
        word=word.slice(width-indent);
      }
      line+=(line.trim()?' ':'')+word;
    }
    if(line.trim())result.push(line);
    return result.join('\n');
  };
  console.log('Pitbox  ·  the pit crew for your coding agents\n');
  console.log('Usage: pitbox <command> [options]\n');
  console.log(wrap('Gives reviewed Skills a home you own and lets you carry them across coding agents: '+
    `${harnessLabels.join(', ')}, globally or per project.`,0));
  if(all){
    console.log('');
    console.log(wrap('General agents (~/.agents/skills) serves Codex, Grok Build, OpenCode and Pi together. Claude Code and available '+
      'harness-own folders are separate targets.',0));
  }
  for(const section of sections){
    console.log(`\n${section.group.toUpperCase()}\n`);
    for(const [syntax,text] of section.commands){
      const tier=COMMAND_TIERS[top(syntax)];
      // The short help lists stable commands only, so it names the tier once instead of per row.
      const description=tier==='advanced'||!command?text:`${tier[0].toUpperCase()+tier.slice(1)}: ${text}`;
      if(syntax.length>syntaxWidth)console.log(`${wrap(syntax,2)}\n${wrap(description,4)}`);
      else console.log(`  ${syntax.padEnd(syntaxWidth)}  ${wrap(description,syntaxWidth+4).trimStart()}`);
    }
  }
  if(all)console.log('\nExamples:\n\n  pitbox search animation\n  pitbox sync <skill> --target agents\n  pitbox update gsap --check');
  console.log('');
  console.log(wrap('Preview first, then apply with --yes --expect <plan_ref>. --brief prints one JSON line, --json the envelope.',0));
  if(!command)console.log(wrap('These commands are stable. pitbox help all lists every command.',0));
  if(command)console.log(wrap('Unmarked commands are advanced. Tiers: Stable carries the compatibility promise; Advanced is supported '+
    'but may change in any '+
    'release; Experimental may change or be removed. See https://github.com/elmokirk/pitbox/blob/main/docs/site/reference/json-contract.md.',0));
  if(command&&HELP_DETAILS[command]){
    console.log('\nUsage and behavior:\n');
    console.log(HELP_DETAILS[command].map(line=>wrap(line,2)).join('\n\n'));
  }
}

export function printVersion(opts){
  report(opts,{command:'version',data:{version:packageVersion}},`pitbox ${packageVersion}`);
}
