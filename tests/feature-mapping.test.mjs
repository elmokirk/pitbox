import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {HIDDEN_COMMANDS} from '../scripts/lib/cli/help.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const cli=fs.readFileSync(path.join(root,'scripts','skillctl.mjs'),'utf8');
const publicMap=path.join(root,'docs/product/public/FEATURE-MAPPING.md');
const md=fs.readFileSync(fs.existsSync(publicMap)?publicMap:path.join(root,'docs/product/FEATURE-MAPPING.md'),'utf8');

function extractRoutes(){
  const start=cli.indexOf('const routeOptions={');
  const end=cli.indexOf('\n};',start);
  if(start<0||end<0)throw new Error('routeOptions table not found in scripts/skillctl.mjs');
  const block=cli.slice(start,end);
  const routes=[];
  const re=/(?:'([^']+)'|([a-z][a-z0-9-]*))\s*:\s*\[/g;
  let m;
  while((m=re.exec(block))!==null)routes.push(m[1]||m[2]);
  return routes.filter(route=>!HIDDEN_COMMANDS.has(route.split(' ')[0]));
}
const routes=extractRoutes();

function mainTableRows(){
  const start=md.indexOf('## Feature map');
  const end=md.indexOf('## Agent access');
  if(start<0||end<0)throw new Error('feature map table not found in FEATURE-MAPPING.md');
  return md.slice(start,end).split('\n')
    .filter(line=>line.startsWith('|'))
    .filter(line=>!/^\|\s*Feature\s*\|/.test(line))
    .filter(line=>!/^\|\s*---/.test(line));
}
const rows=mainTableRows();
const cell=(line,index)=>(line.split(/(?<!\\)\|/)[index]||'').trim();
const backendYes=rows.filter(l=>cell(l,3).startsWith('✅')).length;
const backendNo=rows.filter(l=>cell(l,3).startsWith('✕')).length;
const frontendYes=rows.filter(l=>cell(l,4).startsWith('✅')).length;
const frontendNo=rows.filter(l=>cell(l,4).startsWith('✕')).length;

describe('feature mapping drift',()=>{
  it('maps provenance in the registry table and Skill reader',()=>{
    const view=cell(rows.find(row=>row.startsWith('| Registry report |')),4);
    const columns=view.match(/table columns \(([^)]+)\)/)?.[1]??'';
    const reader=view.match(/reader fields \(([^)]+)\)/)?.[1]??'';
    for(const field of ['Declared author','Verified owner','Library','Prefix','Source date']){
      expect(columns).toContain(field);
      expect(reader).toContain(field);
    }
    expect(reader).toContain('Source link');
    expect(reader).toContain('origin badge');
  });
  it('maps the scoped read-only audit used by Compare',()=>{
    expect(md).toContain('--skill <name>');
    expect(md).toContain('without snapshot writes');
  });
  it('maps reviewed bundle edits and description shorthand',()=>{
    expect(routes).toContain('edit');
    const row=rows.find(row=>row.startsWith('| Edit Skill |'));
    for(const text of ['--content-file','--description','patch','SkillTextEditor'])expect(row).toContain(text);
  });
  it('maps legacy move hints and installer override diagnostics',()=>{
    expect(md).toContain('legacy move hints');expect(md).toContain('installer override warnings');
  });
  it('maps the scan command, private receipts and strict blocking',()=>{
    const row=rows.find(row=>row.includes('pitbox scan your-skill'));
    expect(row).toContain('private hash receipts');
    expect(row).toContain('Activation and installation block unaccepted High findings.');
    expect(row).toContain('Strict sync also blocks stale receipts.');
    expect(routes).toContain('scan');
  });
  it('maps copy differences and batch onboarding flags',()=>{
    expect(routes).toContain('diff');expect(md).toContain('pitbox diff your-skill --target agents');
    for(const flag of ['--adopt all','adopt --all','--diff','--allow-findings'])expect(md).toContain(flag);
  });
  it('maps own-folder targets and reviewed replacement flags',()=>{
    expect(md).toContain('--replace-divergent --expect');
    expect(md).toContain('[--harness pi,opencode]');
  });
  it('maps reviewed installed updates and non-active target removals',()=>{
    expect(rows.find(row=>row.startsWith('| Update |'))).toContain('Keep this installed version');
    expect(rows.find(row=>row.startsWith('| Update |'))).toContain('--from <installed-copy> --no-sync');
    expect(rows.find(row=>row.startsWith('| Deactivate selected |'))).toContain('staged');
  });
  it('extracts the CLI route table from pitbox',()=>{
    expect(routes.length).toBeGreaterThanOrEqual(40);
    for(const route of ['sync','pack create','pack export','add','provenance set','ui'])expect(routes).toContain(route);
  });
  it('mentions every CLI route in the mapping doc',()=>{
    expect(routes.filter(route=>!md.includes(route))).toEqual([]);
  });
  it('shows destination and selection flags in Pack export and add rows',()=>{
    expect(rows.find(row=>row.includes('pitbox pack export'))).toContain('--repo <owner>/<name>');
    expect(rows.find(row=>row.includes('pitbox add '))).toContain('--skill <name>');
  });
  it('has one mapped feature row per CLI route',()=>{
    expect(backendYes+backendNo).toBe(routes.length);
    expect(frontendYes+frontendNo).toBe(routes.length);
  });
  it('R3.4 lists visible routes without hidden commands',()=>{
    for(const command of HIDDEN_COMMANDS)expect(rows.some(row=>row.includes(`pitbox ${command}`))).toBe(false);
    expect(md).toContain('UpdateCheckDialog checks and applies a reviewed batch');
    expect(md).not.toContain('agents and the owner never guess');
  });
  it('lists the eight stdio MCP tools',()=>{
    const server=fs.readFileSync(path.join(root,'scripts','mcp-server.mjs'),'utf8');
    const tools=[...server.slice(server.indexOf('const TOOLS=['),server.indexOf('\n];',server.indexOf('const TOOLS=['))).matchAll(/\{name:'([^']+)'/g)].map(match=>match[1]);
    const section=md.slice(md.indexOf('## Agent access (MCP)'),md.indexOf('## Frontend-only'));
    const mapped=[...section.matchAll(/\| \x60([a-z_]+)\x60 \|/g)].map(match=>match[1]);
    expect(tools).toHaveLength(8);expect(mapped.sort()).toEqual(tools.sort());
  });
  it('states backend counts that match the table exactly',()=>{
    const m=md.match(/Backend\s+(\d+)\s*✅\s*\/\s*(\d+)\s*✕/);
    expect(m).not.toBeNull();
    expect(Number(m[1])).toBe(backendYes);
    expect(Number(m[2])).toBe(backendNo);
  });
  it('states frontend counts that match the table exactly',()=>{
    const m=md.match(/Frontend\s+(\d+)\s*✅\s*\/\s*(\d+)\s*✕/);
    expect(m).not.toBeNull();
    expect(Number(m[1])).toBe(frontendYes);
    expect(Number(m[2])).toBe(frontendNo);
  });
  it('states the route total that matches the CLI table',()=>{
    const m=md.match(/(\d+)\s*CLI routes mapped/);
    expect(m).not.toBeNull();
    expect(Number(m[1])).toBe(routes.length);
  });
  // Personal names are checked by the product export leak scan (deny terms are never hard-coded).
  it('stays L1-safe: no user paths',()=>{
    expect(md).not.toContain('C:\\Users');
  });
});
