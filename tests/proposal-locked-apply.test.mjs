import {it,expect,afterEach,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

let root;
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.resetModules();if(root)fs.rmSync(root,{recursive:true,force:true});});

async function fixture(){
  root=createWorkspaceFixture();
  vi.stubEnv('PITBOX_ROOT',root);vi.stubEnv('HOME',root);vi.stubEnv('USERPROFILE',root);vi.resetModules();
  const requests=await import('../scripts/commands/requests.mjs');
  const scan=await import('../scripts/lib/scan-state.mjs');
  const dir=path.join(root,'skills/active/meta/sample-skill');
  const draft={id:'prop-locked',kind:'propose_skill',action:'propose',skill:'sample-skill',status:'pending',actor:'mcp:example-client',files:[{path:'SKILL.md',content:'---\nname: sample-skill\ndescription: Proposed instructions.\n---\nNew instructions.\n'}]};
  fs.mkdirSync(requests.REQUESTS_DIR(),{recursive:true});
  const file=path.join(requests.REQUESTS_DIR(),draft.id+'.json');fs.writeFileSync(file,JSON.stringify(draft));
  const temps=[],mkdtemp=fs.mkdtempSync;
  vi.spyOn(fs,'mkdtempSync').mockImplementation((prefix,...args)=>{
    const temp=mkdtemp(prefix,...args);if(String(prefix).includes('pitbox-proposal-'))temps.push(temp);return temp;
  });
  return {dir,file,temps,scan,apply:opts=>requests.writeRequestDecision(draft.id,'approved',[],'',opts)};
}

it('prepares once inside the writer lock, preserves retained files and records attribution',async()=>{
  const f=await fixture();fs.writeFileSync(path.join(f.dir,'keep.txt'),'retained');
  const inspect=f.scan.inspectSkill;
  vi.spyOn(f.scan,'inspectSkill').mockImplementation((...args)=>{
    expect(fs.existsSync(path.join(root,'private/local/ui-actions.lock'))).toBe(true);return inspect(...args);
  });
  const result=f.apply();
  expect(result.applied).toMatchObject({new_skill:false,lifecycle:'active',version_to:'1.0.1'});
  expect(fs.readFileSync(path.join(f.dir,'keep.txt'),'utf8')).toBe('retained');
  expect(fs.readFileSync(path.join(f.dir,'SKILL.md'),'utf8')).toContain('New instructions.');
  expect(fs.readFileSync(path.join(f.dir,'skill.yaml'),'utf8')).toContain('mcp:example-client');
  expect(JSON.parse(fs.readFileSync(f.file)).status).toBe('approved');
  expect(f.temps).toHaveLength(1);
  expect(f.temps.every(temp=>!fs.existsSync(temp))).toBe(true);
  expect(fs.existsSync(path.join(root,'private/local/ui-actions.lock'))).toBe(false);
});

it.each(['SKILL.md','keep.txt','skill.yaml'])('refuses external %s changes after preparation without overwriting or deciding',async relative=>{
  const f=await fixture();fs.writeFileSync(path.join(f.dir,'keep.txt'),'retained');
  const original=new Map(['SKILL.md','keep.txt','skill.yaml'].map(name=>[name,fs.readFileSync(path.join(f.dir,name),'utf8')]));
  const review=f.scan.scanReview;let mutated=false;
  vi.spyOn(f.scan,'scanReview').mockImplementation((...args)=>{
    const result=review(...args);
    if(!mutated){mutated=true;fs.appendFileSync(path.join(f.dir,relative),relative==='skill.yaml'?'summary: External change\n':'External change\n');}
    return result;
  });
  expect(()=>f.apply()).toThrow(/changed meanwhile|source changed/i);
  for(const [name,bytes] of original)expect(fs.readFileSync(path.join(f.dir,name),'utf8')).toBe(bytes+(name===relative?(relative==='skill.yaml'?'summary: External change\n':'External change\n'):''));
  expect(JSON.parse(fs.readFileSync(f.file)).status).toBe('pending');
  expect(fs.existsSync(f.file.replace('.json','.resolved'))).toBe(false);
  expect(fs.existsSync(path.join(root,'registry/operations.jsonl'))).toBe(false);
  expect(f.temps.every(temp=>!fs.existsSync(temp))).toBe(true);
  expect(fs.existsSync(path.join(root,'private/local/ui-actions.lock'))).toBe(false);
});

it('cleans the locked candidate and releases both locks on stale-plan refusal',async()=>{
  const f=await fixture(),before=fs.readFileSync(path.join(f.dir,'SKILL.md'));
  expect(()=>f.apply({yes:true,expect:'0'.repeat(64)})).toThrow(/Plan changed/);
  expect(fs.readFileSync(path.join(f.dir,'SKILL.md'))).toEqual(before);
  expect(JSON.parse(fs.readFileSync(f.file)).status).toBe('pending');
  expect(f.temps).toHaveLength(1);expect(f.temps.every(temp=>!fs.existsSync(temp))).toBe(true);
  for(const name of ['ui-actions.lock','request-decisions.lock'])expect(fs.existsSync(path.join(root,'private/local',name))).toBe(false);
});

it('refuses a retained link introduced after preparation, leaving its target untouched',async()=>{
  const f=await fixture(),before=fs.readFileSync(path.join(f.dir,'SKILL.md'));
  const outside=path.join(root,'outside');fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'note.txt'),'external');
  const review=f.scan.scanReview;
  vi.spyOn(f.scan,'scanReview').mockImplementation((...args)=>{
    const result=review(...args);fs.symlinkSync(outside,path.join(f.dir,'linked'),process.platform==='win32'?'junction':'dir');return result;
  });
  expect(()=>f.apply()).toThrow(/link|junction/i);
  expect(fs.readFileSync(path.join(f.dir,'SKILL.md'))).toEqual(before);
  expect(fs.readFileSync(path.join(outside,'note.txt'),'utf8')).toBe('external');
  expect(JSON.parse(fs.readFileSync(f.file)).status).toBe('pending');
  expect(f.temps.every(temp=>!fs.existsSync(temp))).toBe(true);
});

it('restores prior bytes and cleans the candidate when recording the applied scan fails',async()=>{
  const f=await fixture(),before=new Map(['SKILL.md','skill.yaml'].map(name=>[name,fs.readFileSync(path.join(f.dir,name))]));
  vi.spyOn(f.scan,'recordScans').mockImplementation(()=>{throw new Error('injected scan persistence failure');});
  expect(()=>f.apply()).toThrow('injected scan persistence failure');
  for(const [name,bytes] of before)expect(fs.readFileSync(path.join(f.dir,name))).toEqual(bytes);
  expect(JSON.parse(fs.readFileSync(f.file)).status).toBe('pending');
  expect(f.temps.every(temp=>!fs.existsSync(temp))).toBe(true);
  for(const name of ['ui-actions.lock','request-decisions.lock'])expect(fs.existsSync(path.join(root,'private/local',name))).toBe(false);
});
