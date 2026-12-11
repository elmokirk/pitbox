import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {cli,isolatedCli} from '../fixtures/isolated-cli.mjs';

it('runs README Quickstart with reviewed confirmation, ending with current projections and no registry WARN',()=>{
  const f=isolatedCli();
  delete f.env.PITBOX_ROOT;
  try{
    // npm installation is covered by package tests. Keep the README CLI order,
    // using an isolated home, offline installer and confirmation of each fresh plan.
    const readme=fs.readFileSync(new URL('../../README.md',import.meta.url),'utf8').replaceAll('\r','');
    const quickstart=readme.split('## Quickstart\n')[1].match(/`{3}bash\n([\s\S]*?)`{3}/)[1];
    const run=args=>{
      const result=spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000});
      expect(result.status,result.stdout+result.stderr).toBe(0);return result.stdout;
    };
    const commands=quickstart.trim().split('\n');
    expect(commands.shift()).toBe('npm install --global @pitbox/cli');
    for(const command of commands){
      expect(command).toMatch(/^pitbox /);
      const args=command.slice('pitbox '.length).split(' ');
      const result=['init','sync'].includes(args[0])?f.apply(args):f.run(args);
      expect(result.ok).toBe(true);
    }
    expect(fs.existsSync(path.join(f.home,'.claude/skills/pitbox/SKILL.md'))).toBe(true);
    expect(run(['registry','check'])).toContain('PASS registry');
    expect(run(['doctor'])).not.toMatch(/WARN registry/);
    expect(run(['doctor','--verbose'])).toMatch(/PASS registry/);
  }finally{f.cleanup();}
},60000);
