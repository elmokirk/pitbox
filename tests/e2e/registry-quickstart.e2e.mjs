import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';

it('runs README Quickstart commands literally with a local Skill, ending with current projections and no registry WARN',()=>{
  const f=isolatedCli();
  try{
    const source=path.join(f.base,'source');writeSkill(source,'impeccable');
    // Substitute the offline local source and workspace path; keep README flags and order.
    const readme=fs.readFileSync(new URL('../../README.md',import.meta.url),'utf8').replaceAll('\r','');
    const quickstart=readme.split('## Quickstart\n')[1].match(/`{3}bash\n([\s\S]*?)`{3}/)[1];
    let planRef,cwd=f.base;
    const run=args=>{
      const result=spawnSync(process.execPath,[cli,...args],{cwd,env:f.env,encoding:'utf8',timeout:30000});
      expect(result.status,result.stdout+result.stderr).toBe(0);return result.stdout;
    };
    run(['init',f.root,'--adopt','none','--yes']);
    Object.assign(f.env,{GIT_CONFIG_COUNT:'2',GIT_CONFIG_KEY_0:'user.name',GIT_CONFIG_VALUE_0:'Fixture',GIT_CONFIG_KEY_1:'user.email',GIT_CONFIG_VALUE_1:'fixture@example.org'});
    for(const line of quickstart.split('\n')){
      let command=line.replace(/\s+#.*$/,'').trim();
      if(!command||command.startsWith('#'))continue;
      if(command.startsWith('cd ')){cwd=f.root;continue;}
      command=command.replace('https://github.com/pbakaus/impeccable/tree/main/plugin/skills/impeccable',source);
      if(command.includes('PLAN_REF')){expect(planRef).toMatch(/^[a-f0-9]{64}$/);command=command.replace('PLAN_REF',planRef);}
      const tokens=(command.match(/"[^"]*"|[^\s]+/g)||[]).map(token=>token.replace(/^"|"$/g,''));
      if(tokens[0]==='pitbox'){
        const output=run(tokens.slice(1));
        if(tokens[1]==='activate'&&!tokens.includes('--yes'))planRef=output.match(/--expect ([a-f0-9]{64})/)[1];
      }else{
        expect(tokens[0]).toBe('git');
        const result=spawnSync('git',tokens.slice(1),{cwd,env:f.env,encoding:'utf8',timeout:15000});
        expect(result.status,result.stderr).toBe(0);
      }
    }
    expect(run(['registry','check'])).toContain('PASS registry');
    const doctor=run(['doctor']);
    expect(doctor).toMatch(/PASS registry/);
    expect(doctor).not.toMatch(/WARN registry/);
  }finally{f.cleanup();}
},60000);
