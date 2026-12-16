import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {stressFixture} from '../stress/fixture.mjs';
import {copyPath,removePath} from '../../scripts/lib/fs-safe.mjs';
import {writeSkill} from '../fixtures/isolated-cli.mjs';
import {INSTALLATION_STATES,installationState as uiState} from '../../ui/app/utils/installationHealth.ts';
import {installChips} from '../../ui/app/utils/view/installChips.ts';

it('CLI, MCP snapshot, badges and logo states agree for every installation state',()=>{
  const f=stressFixture({count:8});
  try{
    const target=f.targets.find(target=>target.id==='claude-code');
    const name=i=>`generated-${String(i).padStart(4,'0')}`;
    const source=i=>path.join(f.root,'skills','active','meta',name(i));
    const dest=i=>path.join(target.destination,name(i));
    for(const i of [0,1,2,3,5])copyPath(source(i),dest(i),{recursive:true});
    const change=(i,fn)=>{const md=path.join(dest(i),'SKILL.md');fs.writeFileSync(md,fn(fs.readFileSync(md,'utf8')));};
    change(1,text=>text.replace('version: 1.0.0','version: 0.5.0'));
    change(2,text=>text.replace(/\s+version: 1\.0\.0/,'')+'\nDifferent unversioned instructions.\n');
    change(3,text=>text.replace('version: 1.0.0','version: 2.0.0')+'\nEdited outside the workspace.\n');
    fs.symlinkSync(path.join(f.base,'missing-source'),dest(4),'junction');
    removePath(path.join(dest(5),'SKILL.md'));
    // A staged, unversioned divergent copy must remain yellow, just like an active one.
    for(const i of [2,7]){
      const manifest=path.join(source(i),'skill.yaml');
      fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('lifecycle: active','lifecycle: inbox'));
      const staged=path.join(f.root,'skills','inbox','meta',name(i));
      fs.mkdirSync(path.dirname(staged),{recursive:true});fs.renameSync(source(i),staged);
    }
    writeSkill(path.join(target.destination,'foreign-copy'),'foreign-copy');
    const audit=f.run(['harness','audit']).data;
    // Plan 0.1.1 AC-C1: the 'changed' fixture records a higher installed version.
    const expected=['in_sync','older_copy','differs','changed','broken','invalid','missing','not_installed'];
    for(const [i,state] of expected.entries()){
      const row=audit.skills.find(row=>row.name===name(i));
      expect(row.targets[target.id].state).toBe(state);
      // A version difference whose copy was also edited reads "<state> + content differs", as in the CLI (plan 0.1.1).
      const base=INSTALLATION_STATES[state];
      const mixed=row.targets[target.id].drift?.content_changed===true&&['older_copy','changed'].includes(base.key);
      const edited={...base,label:`${base.label} + content differs`,aria:`${base.aria}; the content was also edited`};
      expect(uiState(row,target.id)).toEqual(mixed?edited:base);
      expect(installChips(row,[target.id])[0].state).toBe(state);
      if(['older_copy','differs','changed'].includes(state)){
        expect(row.targets[target.id].changed_files).toBe(1);
        expect(row.targets[target.id].comparison_incomplete).toBe(false);
        expect(installChips(row,[target.id])[0].text).toContain('1 changed file');
      }
    }
    const foreign=audit.skills.find(row=>row.name==='foreign-copy');
    expect(foreign.targets[target.id].state).toBe('foreign');
    expect(uiState(foreign,target.id).color).toBe('info');
    expect(audit.skills.some(row=>row.name==='invalid-folder')).toBe(false);
    for(const invalid of [audit.skills.find(row=>row.name===name(5))]){
      expect(invalid.targets[target.id]).toMatchObject({state:'invalid',reason:expect.any(String)});
    }
    expect(uiState(audit.skills.find(row=>row.name===name(2)),target.id)).toMatchObject({label:'Differs from workspace',color:'warning',shape:'ring'});
    const replies=f.mcp([{method:'initialize'},{method:'tools/call',params:{name:'drift_report'}}]);
    const snapshot=JSON.parse(replies[1].result.content[0].text);
    expect(snapshot.skills).toEqual(audit.skills.map(({realpaths,...row})=>({
      ...row,copy_ids:realpaths.map(()=>expect.stringMatching(/^[a-f0-9]{24}$/))
    })));
    const json=JSON.stringify(snapshot).toLowerCase();
    expect(json).not.toMatch(/(?:^|["\s])[a-z]:[/\\]|"(?:\\{2}|\/(?!\/))/i);
    for(const dir of [f.home,f.root]){
      expect(json).not.toContain(JSON.stringify(dir).slice(1,-1).toLowerCase());
      expect(json).not.toContain(dir.replaceAll('\\','/').toLowerCase());
    }
  }finally{f.cleanup();}
});

it('own-folder installation drives summary status and declared coverage',()=>{
  const f=stressFixture({count:1});
  try{
    const name='generated-0000',source=path.join(f.root,'skills/active/meta',name);
    const manifest=path.join(source,'skill.yaml');
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace(/targets: \[[^\]]+\]/,'targets: [pi]'));
    const target=f.targets.find(target=>target.id==='pi');
    const installed=path.join(target.destination,name);copyPath(source,installed,{recursive:true});
    const md=path.join(installed,'SKILL.md');fs.writeFileSync(md,fs.readFileSync(md,'utf8')+'\nLocal edit.\n');
    const row=f.run(['harness','audit']).data.skills.find(row=>row.name===name);
    expect(row.status).toBe('drifted');
    expect(row.coverage).toEqual({installed:1,total:1});
    // Plan 0.1.1 AC-C1: the kept version with a local edit is content drift, state diverged.
    expect(row.targets.pi.state).toBe('diverged');
    expect(row.targets.agents.state).toBe('not_installed');
  }finally{f.cleanup();}
});

it('every shared state has an accessible label, icon, colour and dot shape',()=>{
  for(const [key,state] of Object.entries(INSTALLATION_STATES)){
    expect(state).toMatchObject({key,label:expect.any(String),icon:expect.stringMatching(/^i-lucide-/),aria:expect.any(String),shape:expect.any(String)});
    expect(state.label.length).toBeGreaterThan(0);expect(state.aria.length).toBeGreaterThan(0);
    const chips=installChips({name:'example',status:'consistent',kind:{},targets:{pi:{kind:'copy',state:key}}},['pi']);
    // Linked folders are deliberately kept out of per-Skill views.
    if(key==='linked')expect(chips).toEqual([]);else expect(chips[0].state).toBe(key);
  }
});
