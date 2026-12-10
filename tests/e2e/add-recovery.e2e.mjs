import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';
import {invoke,remoteSkill} from '../fixtures/lean-output.mjs';
import {addInstallRecovery} from '../fixtures/add-install-recovery.mjs';

it('early and partial add installation failures retain bundles and neighbors; fresh sync plans recover safely',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    addInstallRecovery(f);
  }finally{f.cleanup();}
});

it('explains an upstream with no Skills and refuses a mixed source before staging',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const {args:[command,remote]}=remoteSkill(f,{withoutSkill:true});
    const result=invoke(f,[command,remote,'--json']);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).errors[0].message).toBe('The source contains no Agent Skill (no SKILL.md found).');
    const source=path.join(f.base,'source');
    writeSkill(path.join(source,'skills/healthy'),'healthy-tool');
    const bad=path.join(source,'skills/broken');
    writeSkill(bad,'broken-tool');
    fs.writeFileSync(path.join(bad,'SKILL.md'),'---\nname: [broken\n---\n');
    for(const args of [[],['--yes']]){
      const mixed=invoke(f,['add',source,'--json',...args]);
      expect(mixed.status).toBe(1);
      expect(JSON.parse(mixed.stdout)).toMatchObject({
        errors:[expect.objectContaining({message:'skills/broken/SKILL.md: invalid SKILL.md frontmatter'})],actions:[]
      });
      expect(fs.existsSync(path.join(f.root,'skills/inbox/knowledge/healthy-tool'))).toBe(false);
    }
  }finally{f.cleanup();}
});
