import {afterEach,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

let workspace,external;
afterEach(()=>{
  vi.restoreAllMocks();vi.unstubAllEnvs();vi.resetModules();
  for(const dir of [workspace,external])if(dir)fs.rmSync(dir,{recursive:true,force:true});
});

// Include names and all regular bytes, and record links without following them.
function tree(dir){
  if(!fs.existsSync(dir))return [];
  return fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(entry=>{
    const file=path.join(dir,entry.name);
    if(entry.isSymbolicLink())return [[entry.name,'link',fs.readlinkSync(file)]];
    if(entry.isDirectory())return [[entry.name,'directory'],...tree(file).map(row=>[`${entry.name}/${row[0]}`,...row.slice(1)])];
    return [[entry.name,fs.readFileSync(file).toString('base64')]];
  });
}

async function fixture(){
  workspace=createWorkspaceFixture();external=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-integrity-')));
  // The action lock's parent is normal workspace infrastructure, not staging output.
  fs.mkdirSync(path.join(workspace,'private/local'),{recursive:true});
  vi.stubEnv('PITBOX_ROOT',workspace);vi.stubEnv('HOME',external);vi.stubEnv('USERPROFILE',external);vi.resetModules();
  const source=path.join(external,'selected'),other=path.join(external,'other');
  for(const dir of [source,other]){
    fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nname: selected-skill\ndescription: Synthetic adoption fixture.\n---\n# Instructions\n');
    fs.writeFileSync(path.join(dir,'reference.txt'),dir===source?'Reviewed reference\n':'Other copy\n');
  }
  const core=await import('../scripts/lib/cli/core.mjs');
  const {adoptPathCommand}=await import('../scripts/commands/adopt.mjs');
  const ingest=await import('../scripts/commands/ingest.mjs'),stage=ingest.stageUnits;
  const staging=vi.spyOn(ingest,'stageUnits');
  const temps=[],mkdtemp=fs.mkdtempSync;
  vi.spyOn(fs,'mkdtempSync').mockImplementation((prefix,...args)=>{const dir=mkdtemp(prefix,...args);temps.push(dir);return dir;});
  vi.spyOn(console,'log').mockImplementation(()=>{});
  const opts={path:source,json:true,yes:true};
  // This awaited confirmation is the deterministic barrier: no sleeps or production hooks.
  const confirm=change=>vi.spyOn(core,'previewOrConfirm').mockImplementation(async (_opts,result)=>{
    expect(result.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    expect(fs.existsSync(path.join(workspace,'private/local/ui-actions.lock'))).toBe(false);
    if(opts.yes)opts.expect=result.data.plan_ref;
    change?.();
    return 'apply';
  });
  const clean=(expectedStages=0)=>{
    expect(staging).toHaveBeenCalledTimes(expectedStages);
    expect(temps.length).toBeGreaterThan(0);
    expect(temps.filter(dir=>fs.existsSync(dir))).toEqual([]);
    expect(fs.existsSync(path.join(workspace,'private/local/ui-actions.lock'))).toBe(false);
  };
  return {source,other,core,stage,staging,opts,confirm,clean,apply:()=>adoptPathCommand(opts)};
}

it.each([true,false])('refuses a companion-file change after approval (yes=%s) without any workspace mutation',async yes=>{
  const f=await fixture();f.opts.yes=yes;f.opts.json=yes;
  const before=tree(workspace);
  f.confirm(()=>fs.appendFileSync(path.join(f.source,'reference.txt'),'Late change\n'));
  const applied=f.apply();
  const changed=tree(external);
  await expect(applied).rejects.toThrow(/changed|fresh preview/i);
  expect(tree(workspace)).toEqual(before);expect(tree(external)).toEqual(changed);f.clean();
});

it('reloads occupied names under the action lock and preserves a newly registered winner',async()=>{
  const f=await fixture();const sourceBefore=tree(external);let winnerState;
  const original=f.core.records;
  let lockedReads=0;
  vi.spyOn(f.core,'records').mockImplementation(()=>{
    if(fs.existsSync(path.join(workspace,'private/local/ui-actions.lock')))lockedReads++;
    return original();
  });
  f.confirm(()=>{
    const winner=path.join(workspace,'skills/active/meta/winner');
    fs.cpSync(path.join(workspace,'skills/active/meta/sample-skill'),winner,{recursive:true});
    for(const name of ['skill.yaml','SKILL.md'])fs.writeFileSync(path.join(winner,name),fs.readFileSync(path.join(winner,name),'utf8').replaceAll('sample-skill','selected-skill'));
    fs.writeFileSync(path.join(winner,'winner.txt'),'Concurrent winner\n');
    winnerState=tree(workspace);
  });
  await expect(f.apply()).rejects.toThrow(/changed|fresh preview|collid/i);
  expect(lockedReads).toBeGreaterThan(0);
  expect(tree(workspace)).toEqual(winnerState);expect(tree(external)).toEqual(sourceBefore);f.clean();
});

it.each(['source','ancestor','child'])('refuses a %s link swap before reading outside bytes or writing staging state',async kind=>{
  const f=await fixture();const before=tree(workspace);let externalState;
  const outsideReads=[];
  f.confirm(()=>{
    if(kind==='child')fs.symlinkSync(f.other,path.join(f.source,'linked'),process.platform==='win32'?'junction':'dir');
    else{
      const target=kind==='source'?f.source:external;
      const moved=`${target}-saved`;
      fs.renameSync(target,moved);
      // Keep all fixture paths within the one cleanup root for the ancestor case.
      if(kind==='ancestor')external=moved;
      fs.symlinkSync(kind==='source'?f.other:moved,target,process.platform==='win32'?'junction':'dir');
    }
    externalState=tree(external);
    const read=fs.readFileSync,copy=fs.copyFileSync;
    const outside=file=>typeof file==='string'&&(path.resolve(file).startsWith(f.source+path.sep)||path.resolve(file).startsWith(f.other+path.sep));
    const guard=file=>{if(outside(file)){outsideReads.push(file);throw new Error('UNEXPECTED_EXTERNAL_READ');}};
    vi.spyOn(fs,'readFileSync').mockImplementation((file,...args)=>{guard(file);return read(file,...args);});
    vi.spyOn(fs,'copyFileSync').mockImplementation((file,...args)=>{guard(file);return copy(file,...args);});
  });
  try{
    await expect(f.apply()).rejects.toThrow(/link|changed|fresh preview/i);
    expect(outsideReads).toEqual([]);
    vi.mocked(fs.readFileSync).mockRestore();vi.mocked(fs.copyFileSync).mockRestore();
    expect(tree(workspace)).toEqual(before);expect(tree(external)).toEqual(externalState);f.clean();
  }finally{
    // Remove only the test-created link, never its target.
    if(kind==='ancestor')fs.unlinkSync(path.join(path.dirname(external),path.basename(external).replace(/-saved$/,'')));
  }
});

it.each([false,true])('copies the explicitly chosen snapshot under lock (late source edit=%s)',async lateEdit=>{
  const f=await fixture();let expectedSource=tree(external);
  const canonical=tree(path.join(workspace,'skills/active'));
  f.confirm();
  f.staging.mockImplementation((units,options)=>{
    expect(fs.existsSync(path.join(workspace,'private/local/ui-actions.lock'))).toBe(true);
    expect(units).toHaveLength(1);expect(units[0].dir).not.toBe(f.source);
    expect(tree(units[0].dir)).toEqual(tree(f.source));
    if(lateEdit){
      fs.appendFileSync(path.join(f.source,'reference.txt'),'Edit after locked comparison\n');
      expectedSource=tree(external);
    }
    return f.stage(units,options);
  });
  await f.apply();
  const target=path.join(workspace,'skills/in-progress/knowledge/selected-skill');
  expect(fs.readFileSync(path.join(target,'reference.txt'),'utf8')).toBe('Reviewed reference\n');
  expect(fs.readFileSync(path.join(target,'skill.yaml'),'utf8')).toMatch(/lifecycle: in-progress/);
  expect(fs.readFileSync(path.join(workspace,'ingest/ledger.yaml'),'utf8')).toContain('selected-skill');
  expect(JSON.parse(fs.readFileSync(path.join(workspace,'registry/scan-state.json'))).skills['selected-skill']).toMatch(/^[a-f0-9]{64}$/);
  expect(tree(path.join(workspace,'skills/active'))).toEqual(canonical);
  expect(tree(external)).toEqual(expectedSource);f.clean(1);
});
