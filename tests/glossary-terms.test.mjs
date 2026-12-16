// AC14 (ADR-004): the glossary terms are the only meanings in public files. Retired product words fail here.
import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
// docs/product/public exists only in the source checkout; the product export maps its files to the repository root.
const walk=dir=>!fs.existsSync(path.join(root,dir))?[]:fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(`${dir}/${e.name}`):e.name.endsWith('.md')?[`${dir}/${e.name}`]:[]);
const FILES=['README.md','CONTEXT.md','llms.txt','examples/skills/pitbox/SKILL.md','plugins/claude-code/skills/pitbox/SKILL.md','plugins/codex/skills/pitbox/SKILL.md',...walk('docs/site'),...walk('docs/product/public')];
// Code spans, fenced blocks and link targets hold command names, fields and file names (legacy `library`, `sync`), not product words.
const prose=text=>text.replace(/```[\s\S]*?```/g,block=>block.replace(/[^\n]/g,'')).replace(/`[^`\n]*`/g,'').replace(/\]\([^)]*\)/g,']');
// Only the user-visible strings of the CLI help and the MCP server instructions, not identifiers.
const helpStrings=()=>[...fs.readFileSync(path.join(root,'scripts/lib/cli/help.mjs'),'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(m=>m[1]).join('\n');
// User-visible CLI strings of the intake command: literals with a space are messages, not identifiers or option names.
const intakeStrings=()=>[...fs.readFileSync(path.join(root,'scripts/commands/ingest.mjs'),'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map(m=>(m[1]??m[2]).replace(/\$\{[^}]*(?:\}|$)/g,'')).filter(text=>/ /.test(text)).join('\n');
const serverInstructions=()=>fs.readFileSync(path.join(root,'scripts/mcp-server.mjs'),'utf8').match(/const SERVER_INSTRUCTIONS='([^'\n]*)'/)[1];

const DENY=[
  [/Review candidates/i,'second review list; the Inbox review is the one review place'],
  [/\b(?:inbox|governed|confirmed|activate an?|existing|review)\s+candidates?\b|\bcandidates? (?:for|in|into) (?:the )?Inbox\b/i,'an Inbox Skill is a Skill, not a candidate'],
  [/\bStandalone\b/,'retired Inbox group label; Skills group by Source'],
  [/Origin not recorded/i,'retired label; Skills without a Source say so in Source words'],
  // "command family" names a group of CLI commands, not the retired Skill grouping.
  [/(?<!command |sync-)\bfamil(?:y|ies)\b/i,'retired grouping; use Source'],
  // "command router" in contributor docs names the CLI dispatcher, not a generated SKILL.md.
  [/(?<!command )\brouter\b/i,'Pitbox never generates a router; use Bundle'],
  [/\bLibrar(?:y|ies)\b/,
    'user collections are Packs, author bundles are Bundles; `library` is only the 0.1.0 manifest key that Pitbox reads as `bundle`'],
  [/\*\*Sync[^*]*\*\*|\bSync (?:button|tab|column|action)\b/,'UI label is Install; sync stays a CLI command name'],
  [/\bskill units?\b/i,'say Skills'],
];

it('AC14 keeps retired product words out of public files',()=>{
  const sources=[...FILES.filter(file=>fs.existsSync(path.join(root,file))).map(file=>[file,prose(fs.readFileSync(path.join(root,file),'utf8'))]),['scripts/lib/cli/help.mjs',helpStrings()],['scripts/mcp-server.mjs SERVER_INSTRUCTIONS',serverInstructions()],['scripts/commands/ingest.mjs',intakeStrings()]];
  expect(sources.length).toBeGreaterThan(60);
  const hits=sources.flatMap(([file,text])=>text.split('\n').flatMap((line,i)=>DENY.filter(([re])=>re.test(line)).map(([re,why])=>`${file}:${i+1} ${line.match(re)[0]} (${why})`)));
  expect(hits).toEqual([]);
});

// User-visible CLI strings say Skill, never "unit"; identifiers inside ${...} are stripped, so `unit.name` stays allowed.
it('keeps "unit" out of user-visible CLI strings',()=>{
  const hits=[['scripts/lib/cli/help.mjs',helpStrings()],['scripts/commands/ingest.mjs',intakeStrings()]]
    .flatMap(([file,text])=>text.split('\n').filter(line=>/\bunit(?:s|\(s\))?\b/i.test(line)).map(line=>`${file}: ${line}`));
  expect(hits).toEqual([]);
});
