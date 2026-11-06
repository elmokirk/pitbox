import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';

it.each(['ingest-from','add','adopt-path','adopt-named','adopt-all'])('%s refuses a new Skill without a description before staging',command=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(command.startsWith('adopt-')&&command!=='adopt-path'?path.join(f.home,'.claude/skills'):f.base,'new-tool');
    writeSkill(source,'new-tool');
    fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: new-tool\n---\n# Instructions\n');
    const args=command==='adopt-path'?['adopt','--path',source]:command==='adopt-named'?['adopt','new-tool']:command==='adopt-all'?['adopt','--all']:[command,source];
    for(const yes of [false,true]){
      const result=spawnSync(process.execPath,[cli,...args,'--json',...(yes?['--yes']:[])],{cwd:f.base,env:f.env,encoding:'utf8'});
      expect(result.status,result.stdout+result.stderr).toBe(1);
      expect(JSON.parse(result.stdout).errors[0].message).toContain('description must be a non-empty string');
    }
    expect(f.run(['status']).data.skills.some(skill=>skill.name==='new-tool')).toBe(false);
  }finally{f.cleanup();}
},30000);

it.each(['""','"   "','[]','42'])('ingest rejects a non-text or blank member description: %s',description=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'bundle');writeSkill(source,'bundle');
    const member=path.join(source,'skills/member');writeSkill(member,'member');
    fs.writeFileSync(path.join(member,'SKILL.md'),'---\nname: member\ndescription: '+description+'\n---\n# Instructions\n');
    const result=spawnSync(process.execPath,[cli,'add',source,'--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('description must be a non-empty string');
    expect(f.run(['status']).data.skills.some(skill=>skill.name==='bundle')).toBe(false);
  }finally{f.cleanup();}
},30000);

it('validate warns about an existing Skill without a description without rejecting the workspace',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const file=path.join(f.root,'skills/active/meta/pitbox/SKILL.md');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/^description:.*\r?\n/m,''));
    fs.writeFileSync(path.join(f.root,'registry/skills.yaml'),'product: pitbox\nskills: []\n');
    const result=f.run(['validate']);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings.some(warning=>warning.message.includes('description must be a non-empty string'))).toBe(true);
  }finally{f.cleanup();}
},30000);
