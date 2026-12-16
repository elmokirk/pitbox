import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {leakScan} from '../scripts/commands/export.mjs';
import {nodeCliInvocation} from '../scripts/lib/node-cli.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(repo,'scripts','skillctl.mjs');
const L2=/^(skills|ingest|private|planning|agents|evals)\/|^registry\/(skills\.yaml|packs\.yaml|operations\.jsonl|install-status\.json|harness-audit\.json|pitbox\.settings\.json|_requests\/)|^(REPO_MAP\.md|QA\.md|CHECKSUMS)|(^|\/)\.git(\/|$)/;
const temps=[];
const tempDir=()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-export-'));temps.push(dir);return dir;};
const walk=(dir,base=dir)=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name),base):[path.relative(base,path.join(dir,e.name)).replaceAll(path.sep,'/')]).sort();
const put=(dir,rel,text)=>{fs.mkdirSync(path.dirname(path.join(dir,rel)),{recursive:true});fs.writeFileSync(path.join(dir,rel),text);};
afterEach(()=>{for(const dir of temps.splice(0))fs.rmSync(dir,{recursive:true,force:true});});

function exportCli(source,args){
  const run=spawnSync(process.execPath,[cli,'export','product',...args],{cwd:source,encoding:'utf8',timeout:60000,env:{...process.env,PITBOX_ROOT:source}});
  let json=null;
  try{json=JSON.parse(run.stdout);}catch{}
  return {status:run.status,stdout:run.stdout,stderr:run.stderr,json};
}

// A tiny source repository: the export only copies Git-tracked, allowlisted files.
function fixtureSource(){
  const source=tempDir();
  put(source,'registry/skills.yaml','product: pitbox\nskills: []\n');
  put(source,'registry/harnesses.yaml','harnesses: {}\n');
  put(source,'export-allowlist.txt',['# fixture allowlist','README.md','docs/**','!docs/internal.md','scan-allow LICENSE','LICENSE','public/AGENTS.md -> AGENTS.md',''].join('\n'));
  put(source,'README.md','# Product\n');
  put(source,'LICENSE','Copyright (c) Zorblax Labs\n');
  put(source,'docs/guide.md','Run `pitbox status`. Contact: maintainer@example.com\n');
  put(source,'docs/internal.md','internal notes\n');
  put(source,'notes.md','not listed\n');
  put(source,'public/AGENTS.md','# Agents\n');
  put(source,'untracked.md','x\n');
  const git=args=>spawnSync('git',['-C',source,...args],{encoding:'utf8'});
  expect(git(['init','-q']).status).toBe(0);
  expect(git(['add','registry','export-allowlist.txt','README.md','LICENSE','docs','notes.md','public']).status).toBe(0);
  return source;
}
const terms=(dir,lines)=>{const file=path.join(dir,'deny-terms.txt');fs.writeFileSync(file,lines.join('\n'));return file;};

const author=JSON.parse(fs.readFileSync(path.join(repo,'package.json'),'utf8')).author;
const holder=author.split(' (')[0];
const attributionFiles=[
  ['package.json',['author']],
  ['.claude-plugin/marketplace.json',['owner','name']],
  ['plugins/claude-code/.claude-plugin/plugin.json',['author','name']],
  ['plugins/codex/.codex-plugin/plugin.json',['author','name']],
  ['plugins/hermes/plugin.json',['author','name']]
];
const scanAttribution=(rel,text,productAttribution=true)=>leakScan([{rel,bytes:Buffer.from(text)}],{denyTerms:[holder,...holder.split(' ')],productAttribution}).errors;
describe('exact approved product attribution',()=>{
  it.each(attributionFiles)('allows only the approved field in %s',(rel,keys)=>{
    const original=fs.readFileSync(path.join(repo,rel),'utf8');
    expect(scanAttribution(rel,original)).toEqual([]);
    expect(scanAttribution(rel,original,false).some(e=>e.code==='leak-deny-term')).toBe(true);
    for(const field of ['description','unrelated']){
      const changed=JSON.parse(original);changed[field]=holder;
      expect(scanAttribution(rel,JSON.stringify(changed)).some(e=>e.code==='leak-deny-term')).toBe(true);
    }
    const changed=JSON.parse(original),parent=keys.slice(0,-1).reduce((obj,key)=>obj[key],changed),key=keys.at(-1);
    parent[key]+=' unapproved';
    expect(scanAttribution(rel,JSON.stringify(changed)).some(e=>e.code==='leak-deny-term')).toBe(true);
    expect(scanAttribution('new-file.json',original).some(e=>e.code==='leak-deny-term')).toBe(true);
    expect(scanAttribution(rel,original+' invalid').some(e=>e.code==='leak-deny-term')).toBe(true);
  });
  it('does not exempt duplicate values, nested fields or other safety findings',()=>{
    for(const text of [JSON.stringify({nested:{author},description:holder}),`{"author":${JSON.stringify(author)},"author":${JSON.stringify(author)}}`])
      expect(scanAttribution('package.json',text).some(e=>e.code==='leak-deny-term')).toBe(true);
    for(const [description,code] of [[['C:','Users','private-person','file'].join('\\'),'leak-home-path'],['sk-'+'a'.repeat(24),'leak-secret']])
      expect(scanAttribution('package.json',JSON.stringify({author,description})).some(e=>e.code===code)).toBe(true);
    expect(scanAttribution('skills/private/SKILL.md',author).some(e=>e.code==='leak-l2-path')).toBe(true);
  });
  it('allows only the exact existing copyright line, with LF or CRLF',()=>{
    const license=fs.readFileSync(path.join(repo,'LICENSE'),'utf8').replaceAll('\r\n','\n');
    for(const text of [license,license.replaceAll('\n','\r\n')])expect(scanAttribution('LICENSE',text)).toEqual([]);
    for(const text of [license+'\n'+holder,license.replace('Copyright','Changed copyright'),license.replace(holder,holder+' extra')])
      expect(scanAttribution('LICENSE',text).some(e=>e.code==='leak-deny-term')).toBe(true);
    expect(scanAttribution('another/LICENSE',license).some(e=>e.code==='leak-deny-term')).toBe(true);
  });
  it('exports intended attribution unchanged and refuses unrelated content without a partial tree',()=>{
    const source=fixtureSource(),parent=tempDir(),deny=terms(parent,[holder]);
    put(source,'LICENSE',fs.readFileSync(path.join(repo,'LICENSE'),'utf8'));
    fs.appendFileSync(path.join(source,'export-allowlist.txt'),'\n'+attributionFiles.map(([rel])=>rel).join('\n'));
    // Remove the legacy whole-file exception from this fixture.
    const allow=path.join(source,'export-allowlist.txt');fs.writeFileSync(allow,fs.readFileSync(allow,'utf8').replace('scan-allow LICENSE',''));
    for(const [rel] of attributionFiles)put(source,rel,fs.readFileSync(path.join(repo,rel),'utf8'));
    expect(spawnSync('git',['-C',source,'add','.'],{encoding:'utf8'}).status).toBe(0);
    const out=path.join(parent,'valid');
    expect(exportCli(source,['--out',out,'--deny-terms',deny,'--json','--yes']).status).toBe(0);
    for(const [rel] of attributionFiles)expect(JSON.parse(fs.readFileSync(path.join(out,rel),'utf8'))).toEqual(JSON.parse(fs.readFileSync(path.join(repo,rel),'utf8')));
    for(const rel of ['package.json','LICENSE','docs/guide.md']){
      const original=fs.readFileSync(path.join(source,rel),'utf8');
      put(source,rel,rel.endsWith('.json')?JSON.stringify({...JSON.parse(original),description:holder}):original+'\n'+holder);
      const result=exportCli(source,['--out',path.join(parent,'invalid'),'--deny-terms',deny,'--json','--yes']);
      expect(result.status).toBe(1);
      expect(result.json.errors.some(e=>e.code==='leak-deny-term')).toBe(true);
      expect(fs.readdirSync(parent).sort()).toEqual(['deny-terms.txt','valid']);
      put(source,rel,original);
    }
  },60000);
});

describe('export product (fixture source)',()=>{
  it('previews without --yes, then writes only allowlisted files without Git history',()=>{
    const source=fixtureSource(),parent=tempDir(),out=path.join(parent,'tree'),deny=terms(parent,['zorblax']);
    const preview=exportCli(source,['--out',out,'--deny-terms',deny,'--json']);
    expect(preview.status,preview.stderr).toBe(0);
    expect(preview.json.ok).toBe(true);
    expect(preview.json.data.paths).toEqual(['AGENTS.md','LICENSE','README.md','docs/guide.md']);
    expect(fs.existsSync(out)).toBe(false);
    const result=exportCli(source,['--out',out,'--deny-terms',deny,'--json','--yes']);
    expect(result.status,result.stdout).toBe(0);
    expect(result.json.ok).toBe(true);
    expect(walk(out)).toEqual(['AGENTS.md','LICENSE','README.md','docs/guide.md']);
    expect(result.json.warnings.some(w=>w.type==='deny-term-allowed')).toBe(true);
    expect(fs.readdirSync(parent).sort()).toEqual(['deny-terms.txt','tree']);
  },60000);

  it('fails on an injected personal path and leaves nothing behind',()=>{
    const source=fixtureSource(),parent=tempDir(),out=path.join(parent,'tree');
    put(source,'docs/guide.md',`See ${['C:','Users','jane-doe','notes.txt'].join('\\')}\n`);
    const result=exportCli(source,['--out',out,'--deny-terms',terms(parent,['zorblax']),'--json','--yes']);
    expect(result.status).toBe(1);
    expect(result.json.ok).toBe(false);
    expect(result.json.errors.map(e=>e.code)).toContain('leak-home-path');
    expect(fs.readdirSync(parent)).toEqual(['deny-terms.txt']);
  },60000);

  it('fails on an injected deny term outside scan-allow files',()=>{
    const source=fixtureSource(),parent=tempDir(),out=path.join(parent,'tree');
    put(source,'docs/guide.md','Built by the Zorblax team.\n');
    const result=exportCli(source,['--out',out,'--deny-terms',terms(parent,['zorblax']),'--json','--yes']);
    expect(result.status).toBe(1);
    expect(result.json.errors).toEqual([{code:'leak-deny-term',message:'docs/guide.md:1: deny term'}]);
    expect(fs.existsSync(out)).toBe(false);
  },60000);

  it('writes text files with LF and leaves binary files untouched',()=>{
    const source=fixtureSource(),parent=tempDir(),out=path.join(parent,'tree');
    put(source,'docs/crlf.md','first line\r\nsecond line\r\r\nlast line\n');
    const binary=Buffer.from([0,13,10,66]);
    fs.writeFileSync(path.join(source,'docs','binary.bin'),binary);
    expect(spawnSync('git',['-C',source,'add','docs'],{encoding:'utf8'}).status).toBe(0);
    const result=exportCli(source,['--out',out,'--deny-terms',terms(parent,['zorblax']),'--json','--yes']);
    expect(result.status,result.stdout).toBe(0);
    expect(fs.readFileSync(path.join(out,'docs','crlf.md'),'utf8')).toBe('first line\nsecond line\nlast line\n');
    expect(binary.equals(fs.readFileSync(path.join(out,'docs','binary.bin')))).toBe(true);
  },60000);

  it('refuses a non-empty target, a target inside the source repo and a missing mapped source',()=>{
    const source=fixtureSource(),parent=tempDir();
    put(parent,'busy/file.txt','x');
    const busy=exportCli(source,['--out',path.join(parent,'busy'),'--json','--yes']);
    expect(busy.status).toBe(1);
    expect(busy.json.errors[0].message).toMatch(/must be empty or absent/);
    const inside=exportCli(source,['--out',path.join(source,'export'),'--json','--yes']);
    expect(inside.status).toBe(1);
    expect(inside.json.errors[0].message).toMatch(/outside the source repository/);
    expect(fs.existsSync(path.join(source,'export'))).toBe(false);
    spawnSync('git',['-C',source,'rm','-q','--cached','public/AGENTS.md']);
    const missing=exportCli(source,['--out',path.join(parent,'tree'),'--json']);
    expect(missing.status).toBe(1);
    expect(missing.json.errors[0].message).toMatch(/missing or untracked source: public\/AGENTS\.md -> AGENTS\.md/);
  },60000);
});

// Register source export checks only where the Git checkout and all mapped sources exist.
const allowlistPath=path.join(repo,'export-allowlist.txt');
const allowlist=fs.existsSync(allowlistPath)?fs.readFileSync(allowlistPath,'utf8'):'';
const mappedSources=[...allowlist.matchAll(/^([^#!\s]\S*) -> /gm)].map(m=>m[1]);
const realRepo=fs.existsSync(path.join(repo,'.git'))&&fs.existsSync(allowlistPath)&&mappedSources.every(src=>fs.existsSync(path.join(repo,src)));
const requiredExportSuite=process.env.PITBOX_EXPORT_SUITE==='required';

if(realRepo)describe('export product (this repository)',()=>{
  it('has no whole-file attribution allowance',()=>{
    expect(allowlist).not.toMatch(/^scan-allow\s/m);
  });
  it('exports only allowlisted product paths, no L2 paths and no Git history',()=>{
    const parent=tempDir(),out=path.join(parent,'tree');
    const result=exportCli(repo,['--out',out,'--deny-terms',terms(parent,[]),'--json','--yes']);
    expect(result.status,result.stdout).toBe(0);
    const files=walk(out);
    expect(files.filter(rel=>L2.test(rel))).toEqual([]);
    expect(files).toContain('scripts/skillctl.mjs');
    expect(files).toContain('ui/nuxt.config.ts');
    expect(files).toContain('ui/server/utils/pitbox.ts');
    for(const file of ['docs/site/guide/workspaces.md','docs/assets/pitbox-mark.svg','docs/assets/pitbox-hero-poster.png','docs/assets/pitbox-hero.mp4'])expect(files).toContain(file);
    expect(files).not.toContain('docs/assets/pitbox-hero.gif');
    expect(files).not.toContain('ui/public/landing/demo-skills-list.png');
    expect(files).not.toContain('export-allowlist.txt');
    expect(files).toContain('.gitattributes');
    expect(files).toContain('llms.txt');
    for(const [,link] of fs.readFileSync(path.join(out,'llms.txt'),'utf8').matchAll(/\]\(([^)]+)\)/g))
      expect(fs.existsSync(path.join(out,link)),`exported llms.txt broken link ${link}`).toBe(true);
    expect(fs.readFileSync(path.join(out,'scripts','skillctl.mjs')).subarray(0,20).toString('utf8'))
      .toBe('#!/usr/bin/env node\n');
    const CRLF=Buffer.from('\r\n');
    for(const rel of files){
      const bytes=fs.readFileSync(path.join(out,rel));
      if(rel==='THIRD-PARTY-NOTICES.md'){
        expect(bytes.equals(fs.readFileSync(path.join(repo,rel)))).toBe(true);
        continue;
      }
      if(!bytes.includes(0))expect(bytes.includes(CRLF),`${rel} still contains CRLF`).toBe(false);
    }
    const oldName=new RegExp(['skill','base'].join(''),'i');
    expect(files.filter(rel=>oldName.test(fs.readFileSync(path.join(out,rel),'utf8')))).toEqual([]);
    for(const name of ['pitbox','agentic-review','skill-lifecycle-manager','pitbox-docs','pitbox-qa'])expect(files).toContain(`examples/skills/${name}/SKILL.md`);
    const preview=exportCli(repo,['--out',path.join(parent,'again'),'--deny-terms',terms(parent,[]),'--json']);
    expect(preview.json.data.paths).toEqual(files);
  },120000);
});

if(realRepo||requiredExportSuite)it.skipIf(!process.env.PITBOX_EXPORT_SUITE)('the exported tree passes its own test suite',()=>{
  expect(realRepo,'export-source-required: The export tests need the complete source checkout. Run npm run test:export there.').toBe(true);
  const parent=tempDir(),out=path.join(parent,'tree');
  const denyFile=process.env.PITBOX_QA_DENY_FILE||terms(parent,[]);
  const exported=exportCli(repo,['--out',out,'--deny-terms',denyFile,'--json','--yes']);
  expect(exported.status,'export-test-scan: Product export did not pass. Check the deny-terms file and review the export scan.').toBe(0);
  if(requiredExportSuite)expect(exported.json.data.deny_terms,'export-terms-empty: Add the owner deny terms to the external file and retry.').toBeGreaterThan(0);
  const env={...process.env,NUXT_TELEMETRY_DISABLED:'1'};
  delete env.PITBOX_EXPORT_SUITE;
  delete env.PITBOX_QA_DENY_FILE;
  delete env.npm_lifecycle_event;
  const ui=path.join(out,'ui');
  function run(file,args,cwd,timeout,label,extraEnv={}){
    const start=Date.now();
    const result=spawnSync(file,args,{cwd,encoding:'utf8',env:{...env,...extraEnv},timeout,maxBuffer:16*1024*1024});
    console.log(`Exported ${label}: exit ${result.status}, ${((Date.now()-start)/1000).toFixed(1)} s`);
    expect(result.error,`Exported ${label}`).toBeUndefined();
    expect(result.status,(result.stdout??'').slice(-4000)+(result.stderr??'').slice(-8000)).toBe(0);
    return result.stdout;
  }
  function npm(args,cwd,timeout,label){
    const command=nodeCliInvocation('npm',args);
    return run(command.file,command.args,cwd,timeout,label);
  }
  npm(['ci'],out,240000,'root npm ci');
  npm(['ci'],ui,240000,'UI npm ci');
  npm(['run','build'],ui,310000,'UI build');
  const vitest=path.join(out,'node_modules','vitest','vitest.mjs');
  const report=path.join(parent,'root-tests.json');
  const reporter=['--reporter=default','--reporter=json',`--outputFile.json=${report}`];
  // The K5 Windows root run took over 32 minutes. Individual Vitest and CLI deadlines still apply.
  run(process.execPath,[vitest,'run',...reporter],out,2400000,'root suite',{PITBOX_REQUIRE_BUILT_UI:'1'});
  const {numPassedTests,numFailedTests,numPendingTests}=JSON.parse(fs.readFileSync(report,'utf8'));
  console.log(`Exported root tests: ${numPassedTests} passed, ${numFailedTests} failed, ${numPendingTests} skipped.`);
  expect(Number.isInteger(numPendingTests),'The exported root test report must contain a skip count.').toBe(true);
  // Four existing platform/source exclusions and the three tests requiring source-only inputs.
  expect(numPendingTests,'Too many skipped tests in the exported root test suite.').toBeLessThanOrEqual(7);
  // The UI's subprocess-heavy tests kept their 5 s deadlines with two workers on the Windows bench.
  const unit=npm(['run','test','--','--maxWorkers=2'],ui,190000,'UI suite');
  console.log(unit.split(/\r?\n/).slice(-8).join('\n'));
},3600000);
