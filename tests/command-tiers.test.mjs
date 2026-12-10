import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {COMMAND_TIERS,HIDDEN_COMMANDS} from '../scripts/lib/cli/help.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
// Derived from the router source so a new top-level command without a tier fails here.
const routed=[...new Set([...fs.readFileSync(cli,'utf8').matchAll(/\bcmd===['"]([a-z][a-z-]*)['"]/g)].map(match=>match[1]))];

describe('command stability tiers',()=>{
  it('gives every routed top-level command a known tier',()=>{
    expect(routed.length).toBeGreaterThan(30);
    expect(routed.filter(name=>!COMMAND_TIERS[name])).toEqual([]);
    expect(Object.keys(COMMAND_TIERS).filter(name=>!routed.includes(name))).toEqual([]);
    expect(new Set(Object.values(COMMAND_TIERS))).toEqual(new Set(['stable','advanced','experimental']));
  });
  it('keeps the stable set to the documented core flow and Skill Lab experimental',()=>{
    const stable=Object.keys(COMMAND_TIERS).filter(name=>COMMAND_TIERS[name]==='stable').sort();
    expect(stable).toEqual(['add','doctor','ingest-from','init','remove','status','sync','validate']);
    expect(COMMAND_TIERS.lab).toBe('experimental');
  });
  it('shows the tier in --help text and --help --json',()=>{
    const text=spawnSync(process.execPath,[cli,'--help'],{encoding:'utf8',timeout:30000});
    expect(text.stdout).toMatch(/status {2,}Stable: List governed skills/);
    expect(text.stdout).toMatch(/init \[path\] {2,}Stable: Create a new Git-versioned workspace/);
    expect(text.stdout).not.toMatch(/\[(?:stable|experimental)\]/);
    expect(text.stdout).not.toMatch(/\blab\b/);
    expect(text.stdout).toMatch(/search <query>\s+Find governed skills/);
    expect(text.stdout).toContain('Unmarked commands are advanced.');
    expect(text.stdout).toContain('https://github.com/elmokirk/pitbox/blob/main/docs/site/reference/json-contract.md');
    expect(text.stdout).not.toContain('See docs/site/');
    const json=JSON.parse(spawnSync(process.execPath,[cli,'--help','--json'],{encoding:'utf8',timeout:30000}).stdout);
    expect(json.schema_version).toBe(1);
    expect(json.data.tiers).toEqual(Object.fromEntries(Object.entries(COMMAND_TIERS).filter(([name])=>!HIDDEN_COMMANDS.has(name))));
    expect(json.data.tiers.lab).toBeUndefined();
    for(const section of json.data.sections)for(const [syntax] of section.commands)expect(COMMAND_TIERS[syntax.split(/\s/)[0]],syntax).toBeTruthy();
  },30000);
});

it.each([60,80,100,120,undefined])('keeps redirected help within %s columns with separated sections',columns=>{
  const env={...process.env};
  if(columns)env.COLUMNS=String(columns);else delete env.COLUMNS;
  const output=spawnSync(process.execPath,[cli,'--help'],{encoding:'utf8',timeout:30000,env});
  expect(output.status).toBe(0);
  expect(output.stdout.split('\n').every(line=>line.length<=(columns||100))).toBe(true);
  expect(output.stdout).not.toMatch(/[ \t]+$/m);
  expect(output.stdout).not.toContain('\u001b');
  expect(output.stdout).toMatch(/status {2,}Stable: List governed skills/);
  expect(output.stdout).toMatch(/ingest-from <source> \[--skill <name>\] \[--rename <name>\]\n {4}Stable: Stage/);
  expect(output.stdout).toContain('\n\nGET STARTED\n\n');
  expect(output.stdout).toContain('\n\nINSTALL & MANAGE\n\n');
});

 it.each(Object.keys(COMMAND_TIERS).filter(name=>!HIDDEN_COMMANDS.has(name)))('%s has its own help usage',name=>{
   const output=spawnSync(process.execPath,[cli,name,'--help','--json'],{encoding:'utf8',timeout:30000});
   const help=JSON.parse(output.stdout).data;
   expect([...help.sections.flatMap(section=>section.commands.map(([syntax])=>syntax)),...help.details].some(line=>line.startsWith(name)||line.startsWith(`pitbox ${name}`)),name).toBe(true);
 });

it('advertises the collision-safe rename flag on both intake commands',()=>{
  for(const command of ['ingest-from','add']){
    const run=spawnSync(process.execPath,[cli,command,'--help'],{encoding:'utf8',timeout:10000});
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('--rename <name>');
  }
});
