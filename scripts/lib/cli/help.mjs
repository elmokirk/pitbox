import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {envelope,emit} from '../json-envelope.mjs';
import {HARNESS_PATHS} from '../harness-paths.mjs';
import {report} from './core.mjs';

const harnessLabels=['claude-code','github-copilot','codex','cursor','opencode','pi'].map(id=>HARNESS_PATHS[id].label);

const packageVersion=JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../package.json',import.meta.url)),'utf8')).version;

// Stability tier per routed top-level command (tests/command-tiers.test.mjs keeps it complete).
// stable: compatibility promise; advanced: supported, may change in any release; experimental: may change or go.
export const COMMAND_TIERS={
  edit:'advanced',
  ui:'advanced',
  init:'stable','ingest-from':'stable',validate:'stable',sync:'stable',status:'stable',doctor:'stable',
  add:'stable',
  scan:'advanced',
  lab:'experimental',
  activate:'advanced',adopt:'advanced',audit:'advanced',connect:'advanced',deactivate:'advanced',
  'deactivate-selected':'advanced','diff':'advanced','duplicate-audit':'advanced',export:'advanced',
  harness:'advanced',help:'advanced',library:'advanced','metadata-sync':'advanced',
  ops:'advanced',pack:'advanced',provenance:'advanced','publish-audit':'advanced',
  registry:'advanced',requests:'advanced',search:'advanced',settings:'advanced','skill-file':'advanced',
  'skill-files':'advanced','sync-all':'advanced','trigger-audit':'advanced',update:'advanced',version:'advanced'
};

// Routed but kept out of --help (not part of the public surface).
export const HIDDEN_COMMANDS=new Set(['lab','export','audit','publish-audit']);

const HELP_SECTIONS={
  'Get started':[
    ['init [path]','Create a new Git-versioned workspace with an example skill'],
    ['ui [--port <number>] [--no-open]','Open the local browser UI for this workspace']
  ],
  'Find & inspect':[
    ['skill-files <name>','List bounded canonical bundle files'],
    ['skill-file <name> --file <relative-path>','Read bounded text or recognized image bytes'],
    ['search <query>','Find governed skills by name or topic'],
    ['duplicate-audit','Review exact normalized content duplicates and shared sources'],
    ['trigger-audit','Find Skills whose descriptions and triggers overlap'],
    ['status','List governed skills with version and lifecycle (including staged Skills)'],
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
    ['adopt [name]|--all|--path <folder>','List ungoverned installed skills, stage one, or stage all of them in one reviewed plan'],
    ['update <name>|--all','Preview an upstream update for one or all governed skills']
  ],
  'Install & manage':[
    ['sync [name]','Choose skills and harness targets in a terminal'],
    ['sync-all [--target id]','Preview/run a batch; --skills scopes selected names'],
    ['deactivate-selected --skills a,b','Remove selected Skills; --harness scopes folders; receipts support resume'],
    ['activate <name>','Review activation for one or more names, or use --library <id>'],
    ['pack list|show|create|update|delete','Curate private explicit Pack members'],
    ['pack export <name> --repo <owner>/<name> --out <dir>','Generate a standalone Skills repository and Claude marketplace'],
    ['requests list','List pending agent requests and proposals'],
    ['requests show <id> [--diff]','Read full local draft; --diff compares proposed files with the workspace copy'],
    ['requests approve|deny <id>','Approve applies a proposal after a reviewed plan; other kinds record the decision and name the command'],
    ['harness sync','Preview/align installed harness skills'],
    ['deactivate <name>','Remove installations and disable the skill'],
    ['library list','List governed skill libraries'],
    ['library install <id>','Scan and preview library members; installation blocks unaccepted High findings']
  ],
  'Inspect & maintain':[
    ['registry check','Verify generated registry'],
    ['provenance set <name> --publication eligible | --labels-map <json>','Preview publication eligibility, or tags per Skill as {"name":["tag"]}; apply with --yes --expect <plan_ref>'],
    ['publish-audit <name>','Check publication and privacy blockers for a Skill'],
    ['registry build','Regenerate registry projections'],
    ['ops log [n]','Show recent operations'],
    ['provenance list|set [name]','Inspect or set Skill provenance after review'],
    ['settings show|set <key> <value>','Inspect or change supported workspace preferences'],
    ['metadata-sync <name>|--all','Preview and synchronize manifest metadata'],
    ['help [command]','Show command usage and behavior'],
    ['version','Print the installed Pitbox version'],
    ['connect <client>','Preview/register the Pitbox MCP server for claude-code, codex or opencode']
  ]
};

const HELP_DETAILS={
  registry:[
    'pitbox registry build [--with-libraries] [--json]',
    'Review projection PLAN lines, then copy the final Next command with --yes --expect <plan_ref>. A successful redirected preview exits 0 without writes.',
    'pitbox registry check verifies freshness; registry report shows installation state.'
  ],
  activate:[
    'pitbox activate <name> --json',
    'pitbox activate <name> --yes --expect <plan_ref>',
    'pitbox activate <name...> --json',
    'pitbox activate <name...> --yes --expect <plan_ref>',
    'pitbox activate --library <id> --json',
    'pitbox activate --library <id> --yes --expect <plan_ref>',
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
    'pitbox harness audit [--skill <name>] [--json]',
    '--skill reads one Skill without writing the global audit snapshot.',
    'pitbox harness sync [--target <harness>] [--skill <name>] [--strict|--no-strict] [--json] [--yes --expect <plan_ref>]',
    'Scan current Skills before aligning installations. Apply blocks unaccepted High findings; --strict also requires current scan receipts.',
    '--no-strict overrides preferences.scan.strict. JSON previews and apply results include scan warnings.'
  ],
  library:[
    'pitbox library install <id> [--strict|--no-strict] [--json] [--yes]',
    'Scan current members in the preview. Installation blocks unaccepted High findings. --strict also requires current scan receipts.',
    'JSON previews and apply results include scan warnings. Existing divergent copies still need separate review.',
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
    'pitbox pack export <name> --repo <owner>/<name> --out <dir> [--owner <name>] [--license <file>] [--copy-external] [--allow-findings <reason>] [--deny-terms <file>] [--check] [--json]',
    'In a TTY, omitted --repo or --out prompts for values, previews, then asks to apply. --json never prompts.',
    'Preview an audited, scanned standalone Pack. Apply to an empty outside directory with --yes --expect <plan_ref>.',
    'External Skills stay pinned references unless --copy-external is given with a LICENSE. --check compares generated files without writing.',
    'pack list|show|create|update|delete curate the workspace Pack definitions.'
  ],
  add:[
    'pitbox add <source> [--skill <name> | -s <name>] [--rename <name>] [--install <targets|default> | --accept-findings] [--strict] [--json] [--yes --expect <plan_ref>]',
    'Alias for ingest-from: owner/repo/skill selects the same Skill as --skill; conflicting selections are refused. Use a GitHub tree URL for deeper paths. JSON and non-terminal calls stage only unless --install is given.',
    'In a terminal, add offers activation and the existing sync target picker after staging (default yes). Decline to see the activate and sync commands for later.',
    '--install claude-code,agents reviews stage, activate and sync together; --install default uses enabled workspace targets. A value is required. Apply with --yes --expect <plan_ref>.',
    '--accept-findings records explicit High-finding acceptance for the reviewed Inbox import. Preview with the flag and apply with --yes --expect; omit --install.',
    'Activation and installation block unaccepted High findings. Success names the written workspace root and installed harness folders.'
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
  doctor:[
    'pitbox doctor [--check-updates] [--json]',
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
    'Targets: claude-code, agents, pi, opencode, cursor, github-copilot. Own folders appear when their harness config folder exists. Codex maps to agents.',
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
    'pitbox adopt <installed-name> [--json]',
    'pitbox adopt --all [--json]: preview staging every ungoverned installed Skill (inbox); byte-identical '+
      'same-name copies collapse to one, divergent copies are skipped with a choose-one hint, and at most 500 Skills stage per run.',
    'For a local UI: preview with --require-plan --json; execute with --require-plan --expect '+
      '<data.plan_ref> --yes --json.',
    'Use --accept-findings on the preview and reviewed apply to record explicit acceptance for Inbox import. --strict otherwise blocks High findings.'
  ],
  requests:[
    'pitbox requests show <id> [--diff] --json',
    'pitbox requests approve|deny <id> [--answers a,b] [--reason X] [--allow-findings <reason>] [--json]',
    'For a local UI: preview with --require-plan --json; execute with --require-plan --expect '+
      '<data.plan_ref> --yes --json.',
    '--diff on show compares the proposed files with the Skill\'s current workspace copy (all added for a new Skill).',
    'Approval scans proposal files or the current sync-request Skill first. Approving a proposal writes its files into '+
      'the Skill (new Skills stage as inbox); a high scan finding blocks the apply unless --allow-findings records a reason. '+
      'Other kinds record the decision and the receipt names the command to run next; --strict also blocks missing/stale sync-request receipts.'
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
  'deactivate-selected':[
    'pitbox deactivate-selected --skills <name,...> [--harness <target,...>] [--json]',
    'Preview first, then apply with --yes --expect <data.plan_ref>. --harness accepts active, staged or turned-off Skills and keeps lifecycle unchanged; omit it for active-only global deactivation.',
    '--status <run-id> reads the receipt; --resume <run-id> retries pending Skills with the original target scope.'
  ],
  'sync-all':[
    'pitbox sync-all [--skills <name,...>] [--target <harness,...>] [--json] [--yes]',
    'Selected skills require --expect <data.plan_ref> on initial execution.',
    '--status <run-id> reads a local receipt; --resume <run-id> retries incomplete batches.',
    'Installation blocks unaccepted High findings. --strict also checks for missing or changed scan hashes.'
  ],
  update:[
    'Preview prints source path, changed files, a short SKILL.md diff and workspace-newer or direction-unknown warnings; every installed-copy apply requires --yes --expect <data.plan_ref>. Multiple divergent harness sources require review.',
    'Use --from <installed-copy-folder> --no-sync to keep a reviewed installed copy without refreshing other copies. Lifecycle stays unchanged.',
    'pitbox update <name> [--from <source>] [--check] [--json] [--yes --expect <plan_ref>]',
    'pitbox update <name> --restore-snapshot [--force] --json previews a snapshot and plan_ref; non-interactive restore requires --yes --expect <plan_ref>.',
    'pitbox update --all --check --json compares GitHub sources without updating.',
    'pitbox update --all --yes --expect <plan_ref> applies the checked batch; --no-sync leaves installed copies for later review.',
    'Batch high findings block before any updates unless --allow-findings <review-reason> is supplied on both check and apply.',
    'See docs/site/reference/update-all.md for batch scope and recovery.',
    'Strict mode blocks High findings before the workspace update. Re-sync always blocks unaccepted High findings. --no-strict overrides the workspace setting.'
  ],
  search:[
    'pitbox search <query> [--all] [--library <id>] [--layer <layer>] [--json]',
    'Results separate governed matches from installed but ungoverned skills.'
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
  if(['scan','adopt','ingest-from','add','update','sync','sync-all','harness','library','pack'].includes(command)&&!HELP_DETAILS[command].some(line=>line.endsWith(scanHelp)))HELP_DETAILS[command].push(({'harness':'harness sync only: ', 'library':'library install only: ', 'pack':'pack export only: '}[command]||'')+scanHelp);
  const matches=([name])=>!command||name.split(/\s|\[/)[0]===command;
  const sections=Object.entries(HELP_SECTIONS)
    .map(([group,commands])=>({group,commands:commands.filter(matches)}))
    .filter(section=>section.commands.length);
  if(asJson){
    const tiers=Object.fromEntries(Object.entries(COMMAND_TIERS).filter(([name])=>!HIDDEN_COMMANDS.has(name)));
    emit(envelope({command:'help',data:{bin:'pitbox',harnesses:harnessLabels,scope:'global skill sync; project scope follows in v0.2',sections,tiers,details:HELP_DETAILS[command]||[]}}));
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
  console.log(wrap(`${harnessLabels.join(', ')}: global skill sync; project scope follows in v0.2`,0));
  console.log('');
  console.log(wrap('General agents (~/.agents/skills) serves Codex, Cursor, GitHub Copilot, OpenCode and Pi together. Claude Code and available harness-own folders are separate targets.',0));
  console.log('');
  console.log(wrap('v0.1 uses --copy. Use --target agents for the shared group and deactivate <name> --harness agents to remove it together.',0));
  for(const section of sections){
    console.log(`\n${section.group.toUpperCase()}\n`);
    for(const [syntax,text] of section.commands){
      const tier=COMMAND_TIERS[syntax.split(/\s/)[0]];
      const description=tier==='advanced'?text:`${tier[0].toUpperCase()+tier.slice(1)}: ${text}`;
      if(syntax.length>syntaxWidth)console.log(`${wrap(syntax,2)}\n${wrap(description,4)}`);
      else console.log(`  ${syntax.padEnd(syntaxWidth)}  ${wrap(description,syntaxWidth+4).trimStart()}`);
    }
  }
  console.log('\nExamples:\n\n  pitbox search animation\n  pitbox sync <skill> --target agents\n  pitbox update gsap --check\n');
  console.log(wrap('Use --json for structured output where supported, and --yes only after reviewing the plan.',0));
  console.log('\nUnmarked commands are advanced.');
  console.log(wrap('Tiers: Stable carries the compatibility promise; Advanced is supported but may change in any '+
    'release; Experimental may change or be removed. See https://github.com/elmokirk/pitbox/blob/main/docs/site/reference/json-contract.md.',0));
  if(command&&HELP_DETAILS[command]){
    console.log('\nUsage and behavior:\n');
    console.log(HELP_DETAILS[command].map(line=>wrap(line,2)).join('\n\n'));
  }
}

export function printVersion(opts){
  report(opts,{command:'version',data:{version:packageVersion}},`pitbox ${packageVersion}`);
}
