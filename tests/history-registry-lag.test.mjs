// Plan 0.1.1, the documented registry lag: when the user has staged a hand edit of registry/skills.yaml, a Pitbox
// commit leaves the registry out. The notice shows how to inspect and save the staged edit; an approved request
// carries the same notice.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {createSandbox} from './helpers/sandbox.mjs';

const leftOut=out=>(out.warnings||[]).find(warning=>warning.type==='history-left-out');
const stageNote=sb=>{
  fs.appendFileSync(path.join(sb.root,'registry','skills.yaml'),'# my note\n');
  expect(sb.git(['add','registry/skills.yaml']).status).toBe(0);
};
function shell(sb,command,powershell){
  const gitBash=path.join(process.env.ProgramFiles||'C:\\Program Files','Git','bin','bash.exe');
  const [bin,args]=powershell?['powershell.exe',['-NoProfile','-NonInteractive','-Command',`${command}; exit $LASTEXITCODE`]]
    :[process.platform==='win32'?gitBash:'bash',['--noprofile','--norc','-c',command]];
  return spawnSync(bin,args,{cwd:sb.base,env:sb.env,encoding:'utf8',timeout:60000,windowsHide:true});
}

it.each(process.platform==='win32'?[false,true]:[false])(
  'RISK-F1P-08 a staged registry edit is named as the cause and the printed step runs as printed (PowerShell: %s)',powershell=>{
    const sb=createSandbox({name:'registry-staged'});
    try{
      for(const name of ['gamma','delta'])sb.apply(['add',sb.source(name)]);
      stageNote(sb);
      const head=sb.git(['rev-parse','HEAD']).stdout.trim();
      const out=sb.apply(['activate','gamma']);
      const warning=leftOut(out);
      expect(warning.paths).toContain('registry/skills.yaml');
      expect(warning.message).toContain('Your staged change of registry/skills.yaml is why it is left out');
      // The commit holds gamma's move, not the registry; the staged edit stays in the index.
      expect(sb.git(['rev-list','--count',`${head}..HEAD`]).stdout.trim()).toBe('1');
      expect(sb.git(['diff','--name-only',head,'HEAD']).stdout).not.toContain('registry/skills.yaml');
      expect(sb.git(['diff','--cached','--name-only']).stdout.trim()).toBe('registry/skills.yaml');
      expect(warning.hint).toContain('redirect it into a file to keep it');
      expect(warning.commands).toEqual([
        expect.stringMatching(/^git -C ".+" diff --cached -- "registry\/skills\.yaml"$/),
        expect.stringMatching(/^git -C ".+" show ":registry\/skills\.yaml"$/)
      ]);
      for(const command of warning.commands){
        const ran=shell(sb,command,powershell);
        expect(ran.status,ran.stderr+ran.stdout).toBe(0);
        expect(ran.stdout).toContain('# my note');
      }
      expect(sb.git(['diff','--cached','--name-only']).stdout.trim()).toBe('registry/skills.yaml');
      // The fixture settles the staged edit explicitly after verifying the commands preserved it.
      expect(sb.git(['restore','--staged','registry/skills.yaml']).status).toBe(0);
      // The next write records the registry: HEAD's registry is the generated one and the tree is clean.
      sb.apply(['activate','delta']);
      expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
      expect(sb.git(['show','HEAD:registry/skills.yaml']).stdout).not.toContain('# my note');
      expect(sb.exec(['doctor','--verbose','--json']).json.data.checks.find(row=>row.id==='last-commit').status).toBe('pass');
    }finally{sb.cleanup();}
  },240000);

it('RISK-F1P-06 an approved removal carries the registry notice of the applied removal',()=>{
  const sb=createSandbox({name:'registry-approve'});
  try{
    sb.apply(['add',sb.source('epsilon')]);
    stageNote(sb);
    const queued=sb.tool('lifecycle_request',{action:'remove',skill:'epsilon',reason:'no longer needed'});
    expect(queued.queued,JSON.stringify(queued)).toBe(true);
    const approved=sb.apply(['requests','approve',queued.request_id]);
    expect(sb.skillDir('epsilon')).toBeNull();
    const warning=leftOut(approved);
    expect(warning,JSON.stringify(approved.warnings)).toBeTruthy();
    expect(warning.message).toContain('Your staged change of registry/skills.yaml is why it is left out');
    expect(warning.commands.some(command=>command.includes(' show ":registry/skills.yaml"'))).toBe(true);
    // HEAD keeps epsilon's older row until the registry is recorded again: that is the documented lag, and it is named.
    expect(sb.git(['show','HEAD:registry/skills.yaml']).stdout).toContain('epsilon');
  }finally{sb.cleanup();}
},240000);
