import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';
import {invoke,remoteSkill} from './fixtures/lean-output.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

it.each(['text','--json','--brief'])('reports safe intake diagnostics (%s)',format=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'source-fixture');
    fs.mkdirSync(source);
    const check=(args,message,hint,input=source)=>{
      const {status,stdout,stderr}=invoke(f,['add',input,...args,...(format==='text'?[]:[format])]);
      expect(status,stdout+stderr).toBe(1);
      // Text names the chosen workspace first (plan 0.1.1); the check is about the source and temporary folders.
      expect((stdout+stderr).replace(/^Workspace: .*$/m,'')).not.toMatch(/pitbox-ingest|pitbox-isolated|source-fixture|private-fixture-yaml/);
      if(format==='--json'){
        const body=JSON.parse(stdout);
        expect(body.errors[0]).toMatchObject({message,...(hint?{hint:expect.stringContaining(hint)}:{})});
        expect(body.actions).toEqual([]);
      }else if(format==='--brief'){
        expect(JSON.parse(stdout)).toMatchObject({msg:message,...(hint?{hint:expect.stringContaining(hint)}:{})});
      }else{
        expect(stderr).toContain(message);
        if(hint)expect(stderr).toContain(hint);
      }
    };
    check([],'The source contains no Agent Skill (no SKILL.md found).','pass that folder path or GitHub folder URL');
    const {args:[,remote]}=remoteSkill(f,{withoutSkill:true});
    check([],'The source contains no Agent Skill (no SKILL.md found).','pass that folder path or GitHub folder URL',remote);
    const first=path.join(source,'skills/first-unit'),second=path.join(source,'skills/second-unit');
    const member=path.join(second,'members/shared-tool');
    writeSkill(first,'first-tool');
    writeSkill(second,'second-tool');
    writeSkill(member,'shared-tool');
    const skill=path.join(member,'SKILL.md');
    fs.writeFileSync(skill,'---\nname: [private-fixture-yaml\n---\n');
    check(['--yes'],'skills/second-unit/members/shared-tool/SKILL.md: invalid SKILL.md frontmatter');
    fs.writeFileSync(skill,'---\nname: shared-tool\ndescription: ""\n---\n');
    check([],'skills/second-unit/members/shared-tool/SKILL.md: description must be a non-empty string');
    writeSkill(member,'shared-tool');
    writeSkill(path.join(first,'members/shared-tool'),'shared-tool');
    // add --yes without --install applies only a reviewed plan (plan 0.1.1 D4): the collision is caught on that apply.
    const reviewed=JSON.parse(invoke(f,['add',source,'--json']).stdout).data?.plan_ref;
    check(['--yes','--expect',String(reviewed)],'pre-stage check: "shared-tool" in "second-tool" (skills/second-unit/SKILL.md) collides with the registry or another Skill; aborting before any copy');
    const inbox=path.join(f.root,'skills/inbox');
    expect(fs.readdirSync(inbox,{recursive:true}).filter(file=>file.endsWith('SKILL.md'))).toEqual([]);
  }finally{f.cleanup();}
});

it('explains capped status and harness audit output in every mode',()=>{
  const f=isolatedCli();
  try{
    const root=createWorkspaceFixture(f.base);
    fs.renameSync(root,f.root);
    const meta=path.join(f.root,'skills/active/meta'),template=path.join(meta,'sample-skill');
    for(let i=0;i<20;i++){
      const name='capped-tool-'+i,dir=path.join(meta,name);
      fs.mkdirSync(dir);
      for(const file of ['SKILL.md','skill.yaml']){
        fs.writeFileSync(path.join(dir,file),fs.readFileSync(path.join(template,file),'utf8').replaceAll('sample-skill',name));
      }
    }
    for(const args of [['status'],['harness','audit']]){
      const result=invoke(f,args);
      expect(result.status,result.stdout+result.stderr).toBe(0);
      expect(result.stdout.trimEnd().split(/\r?\n/).at(-1)).toBe('Showing 20 of 22. Use --all for every entry.');
      const {data}=f.run(args);
      expect(data.skills).toHaveLength(20);
      expect(data.omitted).toMatchObject({skills:2});
      expect(JSON.parse(invoke(f,[...args,'--brief']).stdout)).toMatchObject({
        ok:true,warn:'20 of 22 shown',next:`pitbox ${args.join(' ')} --all`
      });
      expect(invoke(f,[...args,'--all']).stdout).not.toContain('Use --all for every entry.');
      const all=f.run([...args,'--all']).data;
      expect(all.skills).toHaveLength(22);
      expect(all).not.toHaveProperty('omitted');
      const brief=JSON.parse(invoke(f,[...args,'--brief','--all']).stdout);
      expect(brief.did).toContain('capped-tool-19');
      expect(brief).not.toHaveProperty('next');
    }
    const provenance=['provenance','list'];
    expect(invoke(f,provenance).stdout).toContain('22 skill(s)');
    expect(f.run(provenance).data.skills).toHaveLength(22);
    expect(JSON.parse(invoke(f,[...provenance,'--brief']).stdout)).toMatchObject({
      ok:true,warn:'3 of 22 shown',next:'pitbox provenance list --json'
    });
  }finally{f.cleanup();}
});
