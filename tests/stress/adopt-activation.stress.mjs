import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';

it('registers a single native Skill among 50 installations after a stale preview',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    const installed=path.join(f.env.CLAUDE_CONFIG_DIR,'skills');
    const names=Array.from({length:50},(_,index)=>`native-fixture-${index}`);
    const name=names.at(-1),file=path.join(installed,name,'SKILL.md');
    for(const entry of names)writeSkill(path.join(installed,entry),entry);
    const args=['adopt',name,'--activate'];
    const stale=f.run(args).data.plan_ref;
    fs.appendFileSync(file,'\nA native edit after the preview.\n');
    expect(()=>f.run([...args,'--yes','--expect',stale])).toThrow(/plan-stale/);
    const original=fs.readFileSync(file);
    const previous=fs.readdirSync(installed);
    expect(f.apply(args).actions).toContainEqual(expect.objectContaining({target:name,result:'active'}));
    expect(f.run(['harness','audit','--skill',name]).data.skills[0].targets['claude-code'].state).toBe('in_sync');
    expect(fs.readdirSync(installed)).toEqual(previous);
    expect(fs.readFileSync(file)).toEqual(original);
  }finally{f.cleanup();}
});
