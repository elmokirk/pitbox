// Plan 0.1.1: `pitbox doctor` checks the workspace history. Skill files that a .gitignore names and that Git does not
// hold are named; a last commit that does not pass validate is a warning that names the files on disk missing from the
// history (or registry/harnesses.yaml), with read-only inspection commands. The check reads HEAD through a scratch
// index and folder, never the user's index or working files, and no other command runs it.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {commandArgv,createSandbox} from './helpers/sandbox.mjs';

const check=(out,id)=>(out.json?.data?.checks||[]).find(row=>row.id===id);
const doctor=sb=>sb.exec(['doctor','--verbose','--json']);
const indexOf=sb=>fs.readFileSync(path.join(sb.root,'.git','index'));

it('RISK-F1-G5 doctor names a last commit that lacks an ignored Skill file and prints read-only inspection',()=>{
  const sb=createSandbox({name:'doctor-history'});
  try{
    // A folder named "secret" should keep the diagnostic readable without disabling assignment redaction.
    sb.apply(['add',sb.source('secret')]);
    const rel=path.relative(sb.root,sb.skillDir('secret')).split(path.sep).join('/');
    expect(check(doctor(sb),'last-commit').status).toBe('pass');
    // The user drops a Skill file from Git and ignores it: the disk is fine, the last commit is not.
    fs.appendFileSync(path.join(sb.root,'.gitignore'),`\n/${rel}/notes/lf.md\n`);
    expect(sb.git(['rm','-q','--cached',`${rel}/notes/lf.md`]).status).toBe(0);
    expect(sb.git(['commit','-qam','user ignores a Skill file']).status).toBe(0);
    expect(sb.run(['validate']).ok).toBe(true);
    const index=indexOf(sb),head=sb.git(['rev-parse','HEAD']).stdout.trim();
    const out=doctor(sb);
    expect(out.status,out.stdout).toBe(0);
    const ignored=check(out,'skill-files-ignored');
    expect(ignored).toMatchObject({status:'warn',paths:[`${rel}/notes/lf.md`]});
    const last=check(out,'last-commit');
    expect(last.status).toBe('warn');
    expect(last.message).toMatch(new RegExp(`^The last commit does not pass validate: ${rel}: `));
    expect(last.message).toContain(`Files on disk that the last commit does not hold: ${rel}/notes/lf.md.`);
    expect(last.commands).toEqual([expect.stringContaining(`status --ignored=matching "${rel}"`)]);
    // Read-only: the user's index and HEAD are as before; the text output names the check as a warning.
    expect(indexOf(sb).equals(index)).toBe(true);
    expect(sb.git(['rev-parse','HEAD']).stdout.trim()).toBe(head);
    expect(sb.exec(['doctor'],{json:false}).stdout).toMatch(/^WARN last-commit: The last commit does not pass validate/m);
    // The printed command runs without changing HEAD or the index. The owner chooses how to settle the file.
    for(const command of last.commands){
      const r=spawnSync('git',commandArgv(command).slice(1),{env:sb.env,encoding:'utf8'});
      expect(r.status,`${command}\n${r.stderr}`).toBe(0);
    }
    expect(indexOf(sb).equals(index)).toBe(true);
    expect(sb.git(['rev-parse','HEAD']).stdout.trim()).toBe(head);
    expect(sb.git(['add','-f','--',`${rel}/notes/lf.md`]).status).toBe(0);
    expect(sb.git(['commit','-qm','owner settles ignored notes']).status).toBe(0);
    const after=doctor(sb);
    expect(check(after,'last-commit').status).toBe('pass');
    expect(check(after,'skill-files-ignored').status).toBe('pass');
  }finally{sb.cleanup();}
},240000);

it('RISK-F1-G5 doctor names registry/harnesses.yaml when the last commit holds a broken one, and no other command checks HEAD',()=>{
  const sb=createSandbox({name:'doctor-harness'});
  try{
    sb.apply(['add',sb.source('y')]);
    const file=path.join(sb.root,'registry','harnesses.yaml');
    const good=fs.existsSync(file)?fs.readFileSync(file):null;
    fs.writeFileSync(file,'harnesses: [unclosed\n');
    sb.git(['add','-f','registry/harnesses.yaml']);
    expect(sb.git(['commit','-qm','user commits a broken harness file']).status).toBe(0);
    if(good)fs.writeFileSync(file,good);else fs.rmSync(file);
    const last=check(doctor(sb),'last-commit');
    expect(last.status).toBe('warn');
    expect(last.message).toMatch(/harnesses unreadable/);
    expect(last.paths).toEqual(['registry/harnesses.yaml']);
    expect(last.hint).toContain('Repair registry/harnesses.yaml and commit it with git.');
    // Other commands never check out HEAD for this check.
    const trace=path.join(sb.base,'git-trace.txt');
    for(const args of [['status'],['validate'],['list']]){
      sb.exec(args,{env:{GIT_TRACE:trace}});
    }
    const traced=fs.existsSync(trace)?fs.readFileSync(trace,'utf8'):'';
    expect(traced).not.toMatch(/pitbox-doctor-/);
    // Control: doctor's own checkout shows in the same trace.
    const control=path.join(sb.base,'git-trace-doctor.txt');
    sb.exec(['doctor','--json'],{env:{GIT_TRACE:control}});
    expect(fs.readFileSync(control,'utf8')).toMatch(/pitbox-doctor-/);
  }finally{sb.cleanup();}
},240000);
