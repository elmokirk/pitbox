import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';

const windowsShells=[
  ['PowerShell','powershell.exe',['-NoProfile','-NonInteractive','-Command']],
  ['cmd.exe','cmd.exe',['/d','/s','/c']],
  ['Git Bash',path.join(process.env.ProgramFiles||'C:/Program Files','Git/bin/bash.exe'),['--noprofile','--norc','-c']]
];

function assertShellExit(result,expectedStatus,context){
  const diagnostic=`${context}: status=${result.status}, signal=${result.signal}, error=${result.error?.code||'none'} ${result.error?.message||''}, elapsed_ms=${result.elapsedMs??'unknown'}, argv_recorded=${result.argvRecorded??'unknown'}\n${result.stdout||''}${result.stderr||''}`;
  expect(result.error,diagnostic).toBeUndefined();
  expect(result.signal,diagnostic).toBeNull();
  expect(result.status,diagnostic).toBe(expectedStatus);
}

it('does not mistake a timed-out shell process for a completed stale-plan refusal',()=>{
  const f=isolatedCli();
  try{
    const result=spawnSync(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:100});
    expect(result.error?.code).toBe('ETIMEDOUT');
    expect(result.status).toBeNull();
    expect(()=>assertShellExit(result,1,'synthetic shell timeout')).toThrow(/ETIMEDOUT/);
  }finally{f.cleanup();}
});

it.skipIf(process.platform!=='win32').each(windowsShells)('generated Next commands execute in %s',(_name,shell,flags)=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    // Windows PowerShell creates this empty profile directory on startup.
    fs.mkdirSync(path.join(f.home,'AppData/Roaming'),{recursive:true});
    // An executable shim records the actual shell-parsed argv, then runs the real CLI.
    const shim=path.join(f.base,'record.cjs'),record=path.join(f.base,'argv.json');
    fs.writeFileSync(shim,`const fs=require('node:fs'),{spawnSync}=require('node:child_process');fs.writeFileSync(process.env.ARGV_RECORD,JSON.stringify(process.argv.slice(2)));const r=spawnSync(process.execPath,[process.env.TEST_CLI,...process.argv.slice(2)],{stdio:'inherit'});process.exit(r.status??1);`);
    fs.writeFileSync(record,'[]');
    const env={...f.env,ARGV_RECORD:record,TEST_CLI:cli};
    const adjacent=path.join(f.base,'adjacent.txt');fs.writeFileSync(adjacent,'unchanged');
    const folders=['normal','source with spaces',"owner's source",'Grüße-日本語','source & (semi; hash# caret^)'];
    for(const [index,folder] of folders.entries()){
      const name='selected-'+index,source=path.join(f.base,folder);
      writeSkill(source,name);
      const sourceBefore=snapshot(source),homeBefore=snapshot(f.home);
      const siblingsBefore=fs.readdirSync(f.base).sort();
      const args=['add',source,'--skill',name],before=snapshot(f.root);
      const preview=spawnSync(process.execPath,[cli,...args],{cwd:f.base,env,encoding:'utf8'});
      expect(preview.status,preview.stdout+preview.stderr).toBe(0);
      expect(snapshot(f.root)).toEqual(before);
      const next=preview.stdout.match(/^Next: (.+)$/m)?.[1];
      expect(next,preview.stdout).toBeTruthy();
      const ref=next.match(/--expect ([a-f0-9]{64})$/)?.[1];expect(ref).toBeTruthy();
      // Replace only executable resolution; every generated argument is passed unchanged.
      const launch=_name==='PowerShell'?`& '${process.execPath}' '${shim}'`:`"${process.execPath.replaceAll('\\','/')}" "${shim.replaceAll('\\','/')}"`;
      const command=next.replace(/^pitbox/,launch);
      const execute=()=>{
        fs.writeFileSync(record,'[]');
        const started=Date.now();
        const result=spawnSync(shell,[...flags,_name==='cmd.exe'?`"${command}"`:command],{cwd:f.base,env,encoding:'utf8',timeout:30000,windowsVerbatimArguments:_name==='cmd.exe'});
        return {...result,elapsedMs:Date.now()-started,argvRecorded:fs.readFileSync(record,'utf8')!=='[]'};
      };
      // A changed bundle must still refuse the exact generated command before writes.
      const extra=path.join(source,'changed.txt');fs.writeFileSync(extra,'Changed after review.');
      const refused=execute();
      assertShellExit(refused,1,`${_name} stale review, folder ${index}`);
      expect(refused.stdout+refused.stderr).toContain('Plan changed');
      expect(snapshot(f.root)).toEqual(before);
      fs.unlinkSync(extra);
      const applied=execute();
      assertShellExit(applied,0,`${_name} apply, folder ${index}`);
      expect(JSON.parse(fs.readFileSync(record,'utf8'))).toEqual([...args,'--yes','--expect',ref]);
      expect(fs.readFileSync(path.join(f.root,'skills/inbox/knowledge',name,'SKILL.md'),'utf8')).toContain('name: '+name);
      expect(fs.readFileSync(adjacent,'utf8')).toBe('unchanged');
      expect(snapshot(source)).toEqual(sourceBefore);
      expect(snapshot(f.home)).toEqual(homeBefore);
      expect(fs.readdirSync(f.base).sort()).toEqual(siblingsBefore);
      expect(f.run(['status']).data.skills.map(skill=>skill.name).sort()).toEqual(['pitbox',...folders.slice(0,index+1).map((_,i)=>'selected-'+i)].sort());
    }
  }finally{f.cleanup();}
},120000);

it.skipIf(process.platform!=='win32')('Windows refuses unsafe text commands while JSON and direct argv retain valid inputs',()=>{
  const f=isolatedCli();
  const invoke=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000});
  try{
    f.apply(['init',f.root]);
    const adjacent=path.join(f.base,'adjacent.txt');fs.writeFileSync(adjacent,'unchanged');
    const sources=['source $(echo altered)','source `echo altered`','source %PITBOX_ROOT%','source !literal','trailing','doubled'];
    for(const [index,folder] of sources.entries()){
      const name='literal-'+index,source=path.join(f.base,folder);writeSkill(source,name);
      const sourceArg=index===4?source+'\\':index===5?source.replaceAll('\\','\\\\'):source;
      const args=['add',sourceArg,'--skill',name],before=snapshot(f.base);
      const refused=invoke(args);
      expect(refused.status,refused.stdout+refused.stderr).toBe(0);
      expect(refused.stdout).toContain('Apply command unavailable on Windows');
      expect(refused.stdout).toContain('--json');
      expect(refused.stdout).toContain('argument array');
      expect(refused.stdout).not.toMatch(/^Next: /m);
      expect(snapshot(f.base)).toEqual(before);
      const preview=f.run(args);
      expect(preview.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
      expect(snapshot(f.base)).toEqual(before);
      const sourceBefore=snapshot(source),homeBefore=snapshot(f.home),siblings=fs.readdirSync(f.base).sort();
      const extra=path.join(source,'changed.txt');fs.writeFileSync(extra,'Changed after review.');
      const staleBefore=snapshot(f.base);
      const stale=invoke([...args,'--yes','--expect',preview.data.plan_ref,'--json']);
      expect(stale.status,stale.stdout+stale.stderr).not.toBe(0);
      expect(stale.stdout+stale.stderr).toContain('Plan changed');
      expect(snapshot(f.base)).toEqual(staleBefore);
      fs.unlinkSync(extra);
      const applied=invoke([...args,'--yes','--expect',preview.data.plan_ref]);
      expect(applied.status,applied.stdout+applied.stderr).toBe(0);
      expect(fs.readFileSync(path.join(f.root,'skills/inbox/knowledge',name,'SKILL.md'),'utf8')).toContain('name: '+name);
      expect(snapshot(source)).toEqual(sourceBefore);
      expect(snapshot(f.home)).toEqual(homeBefore);
      expect(fs.readdirSync(f.base).sort()).toEqual(siblings);
      expect(fs.readFileSync(adjacent,'utf8')).toBe('unchanged');
    }
    // Description accepts quotes and line breaks even though Windows filenames do not.
    // Pack preview eagerly renders text before report chooses JSON: keep that route working.
    for(const [index,description] of ['literal "quote"','line\nbreak','line\rbreak'].entries()){
      const args=['pack','create','literal-pack-'+index,'--members','pitbox','--description',description];
      const before=snapshot(f.base),refused=invoke(args);
      expect(refused.status,refused.stdout+refused.stderr).toBe(0);
      expect(refused.stdout).toContain('Apply command unavailable on Windows');
      expect(refused.stdout).not.toMatch(/^Next: /m);
      expect(snapshot(f.base)).toEqual(before);
      const preview=f.run(args);
      expect(preview.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
      expect(snapshot(f.base)).toEqual(before);
      const applied=f.run([...args,'--yes','--expect',preview.data.plan_ref]);
      expect(applied.errors).toEqual([]);
      expect(f.run(['pack','show','literal-pack-'+index]).data.pack.description).toBe(description);
      expect(fs.readFileSync(path.join(f.root,'registry/packs.yaml'),'utf8')).toContain('literal-pack-'+index);
      expect(fs.readFileSync(adjacent,'utf8')).toBe('unchanged');
    }
  }finally{f.cleanup();}
},120000);

function snapshot(dir){
  return fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).map(entry=>[entry.name,entry.isDirectory()?snapshot(path.join(dir,entry.name)):fs.readFileSync(path.join(dir,entry.name)).toString('base64')]):null;
}

function reviewAndApply(f,args){
    const invoke=tokens=>spawnSync(process.execPath,[cli,...tokens],{cwd:f.base,env:f.env,encoding:'utf8',timeout:120000});
    const before=snapshot(f.root),preview=invoke(args);
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    expect(snapshot(f.root)).toEqual(before);
    expect(preview.stdout).toMatch(/^PLAN /m);
    const next=preview.stdout.match(/^Next: pitbox (.+)$/m)?.[1];
    expect(next,preview.stdout).toMatch(/--yes --expect [a-f0-9]{64}$/);
    expect(preview.stdout.match(/^Next: /gm)).toHaveLength(1);
    expect(preview.stdout.trim().split('\n').at(-1)).toBe('Next: pitbox '+next);
    const tokens=[...next.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map(m=>m[1]??m[2]??m[3]);
    const applied=invoke(tokens);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(applied.stdout).not.toMatch(/^Next: /m);
    return applied;
}

it('F1/F3/F6/F7 text reviews apply the displayed Next commands',()=>{
  const f=isolatedCli(),applyText=args=>reviewAndApply(f,args);
  try{
    writeSkill(path.join(f.home,'.claude/skills/foreign-tool'),'foreign-tool');
    applyText(['init',f.root,'--adopt','all']);
    f.apply(['activate','foreign-tool']);
    fs.mkdirSync(path.join(f.home,'.pi'),{recursive:true});
    applyText(['sync-all','--skills','pitbox,foreign-tool','--target','claude-code,pi']);
    const installed=path.join(f.home,'.pi/agent/skills/foreign-tool/SKILL.md');
    fs.appendFileSync(installed,'\nOutside edit.\n');
    applyText(['sync','foreign-tool','--target','pi','--replace-divergent']);
    expect(fs.readFileSync(installed,'utf8')).not.toContain('Outside edit.');
    applyText(['deactivate-selected','--skills','pitbox,foreign-tool','--harness','pi']);
    expect(fs.existsSync(installed)).toBe(false);
    const before=snapshot(f.root),absent=spawnSync(process.execPath,[cli,'deactivate-selected','--skills','pitbox,foreign-tool','--harness','pi'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(absent.status,absent.stdout+absent.stderr).toBe(0);
    expect(absent.stdout).toContain('already-absent pitbox -> pi');
    expect(absent.stdout).toContain('already-absent foreign-tool -> pi');
    expect(absent.stdout).not.toMatch(/^Next: /m);expect(snapshot(f.root)).toEqual(before);
    f.apply(['sync','foreign-tool','--target','pi']);
    applyText(['deactivate-selected','--skills','pitbox,foreign-tool','--harness','pi']);
    applyText(['pack','create','your-pack','--members','pitbox']);
    const packBefore=snapshot(f.root);
    const unchangedPack=spawnSync(process.execPath,[cli,'pack','update','your-pack','--members','pitbox'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(unchangedPack.status,unchangedPack.stdout+unchangedPack.stderr).toBe(0);
    expect(unchangedPack.stdout).toContain('Pack unchanged');expect(unchangedPack.stdout).not.toContain('Next:');
    expect(snapshot(f.root)).toEqual(packBefore);
    applyText(['pack','update','your-pack','--members','pitbox,foreign-tool']);
    f.apply(['provenance','set','pitbox','--publication','eligible']);
    f.apply(['pack','create','share-pack','--members','pitbox']);
    const out=path.join(f.base,'pack-output');
    applyText(['pack','export','share-pack','--repo','example/share-pack','--out',out]);
    expect(fs.existsSync(path.join(out,'skillpack.yaml'))).toBe(true);
    applyText(['pack','delete','your-pack']);
    applyText(['registry','build']);
    for(const kind of ['name','path','all']){
      const name='adopt-'+kind,source=path.join(f.home,'.claude/skills',name);writeSkill(source,name);
      applyText(['adopt',...(kind==='name'?[name]:kind==='path'?['--path',source]:['--all'])]);
    }
    const source=path.join(f.base,'upstream');writeSkill(source,'local-tool');
    applyText(['add',source]);fs.appendFileSync(path.join(source,'SKILL.md'),'\nReviewed update.\n');
    applyText(['update','local-tool','--from',source,'--no-sync','--force']);
    expect(fs.readFileSync(path.join(f.root,'skills/inbox/knowledge/local-tool/SKILL.md'),'utf8')).toContain('Reviewed update.');
    for(const decision of ['approve','deny']){
      const id='prop-text-'+decision,file=path.join(f.root,'registry/_requests',id+'.json');
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,JSON.stringify({id,skill:'proposed-'+decision,action:'propose',status:'pending',requested_at:new Date().toISOString(),
        files:[{path:'SKILL.md',content:'---\nname: proposed-'+decision+'\ndescription: Review synthetic notes.\n---\n# Notes\n'}]}));
      applyText(['requests',decision,id,'--reason','Owner decision']);
      expect(JSON.parse(fs.readFileSync(file,'utf8')).status).toBe(decision==='approve'?'approved':'denied');
    }
  }finally{f.cleanup();}
},120000);

it.each([false,true])('batch update text preview applies its single final Next command (check: %s)',check=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    f.apply(['provenance','set','pitbox','--url','https://github.com/example/skills']);
    const repo=path.join(f.base,'upstream');fs.mkdirSync(repo);
    fs.cpSync(path.join(f.root,'skills/active/meta/pitbox'),path.join(repo,'skills/pitbox'),{recursive:true});
    fs.appendFileSync(path.join(repo,'skills/pitbox/SKILL.md'),'\nReviewed upstream instructions.\n');
    for(const args of [['init'],['add','-A'],['-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-m','fixture']]){
      const result=spawnSync('git',args,{cwd:repo,env:f.env,encoding:'utf8'});expect(result.status,result.stderr).toBe(0);
    }
    Object.assign(f.env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(repo).href}.insteadOf`,GIT_CONFIG_VALUE_0:'https://github.com/example/skills'});
    reviewAndApply(f,['update','--all','--no-sync','--force',...(check?['--check']:[])]);
    expect(fs.readFileSync(path.join(f.root,'skills/active/meta/pitbox/SKILL.md'),'utf8')).toContain('Reviewed upstream instructions.');
    const unchanged=spawnSync(process.execPath,[cli,'update','--all','--no-sync','--force'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(unchanged.status,unchanged.stdout+unchanged.stderr).toBe(0);expect(unchanged.stdout).not.toMatch(/^Next: /m);
  }finally{f.cleanup();}
},60000);

it('F6 text review explains invalid skips and lists replacement files and backup before writing',()=>{
  const f=isolatedCli();
  const invoke=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8',timeout:120000});
  try{
    f.apply(['init',f.root]);
    const installed=path.join(f.home,'.pi/agent/skills/pitbox');
    fs.mkdirSync(installed,{recursive:true});
    fs.writeFileSync(path.join(installed,'notes.txt'),'Preserve notes.');
    const skip=invoke(['sync','pitbox','--target','pi']);
    expect(skip.status,skip.stdout+skip.stderr).toBe(0);
    expect(skip.stdout).toContain('SKIP pitbox -> pi: invalid installation');
    expect(skip.stdout).toContain('pitbox sync pitbox --target pi --replace-divergent');
    expect(skip.stdout).not.toContain('--require-plan --json');
    expect(skip.stdout.match(/invalid installation/g)).toHaveLength(1);
    expect(skip.stdout).not.toMatch(/^Next: /m);
    const replacement=invoke(['sync','pitbox','--target','pi','--replace-divergent']);
    expect(replacement.status,replacement.stdout+replacement.stderr).toBe(0);
    expect(replacement.stdout).toContain('removed: notes.txt');
    expect(replacement.stdout).toContain('added: SKILL.md');
    expect(replacement.stdout).toContain('Backup: registry/_backups/pitbox/pi-');
    expect(replacement.stdout.trim().split('\n').at(-1)).toMatch(/^Next: /);
    expect(fs.readFileSync(path.join(installed,'notes.txt'),'utf8')).toBe('Preserve notes.');
  }finally{f.cleanup();}
},120000);

it('renamed GitHub imports keep their local name through batch text review and apply',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const repo=path.join(f.base,'upstream');writeSkill(path.join(repo,'skills/original-tool'),'original-tool');
    const commit=()=>{
      for(const args of [['add','-A'],['-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-m','fixture']]){
        const result=spawnSync('git',args,{cwd:repo,env:f.env,encoding:'utf8'});expect(result.status,result.stderr).toBe(0);
      }
    };
    expect(spawnSync('git',['init'],{cwd:repo,env:f.env}).status).toBe(0);commit();
    Object.assign(f.env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(repo).href}.insteadOf`,GIT_CONFIG_VALUE_0:'https://github.com/example/skills'});
    f.apply(['add','example/skills','--skill','original-tool','--rename','local-tool']);
    fs.appendFileSync(path.join(repo,'skills/original-tool/SKILL.md'),'\nReviewed upstream edit.\n');commit();
    f.apply(['activate','local-tool']);
    reviewAndApply(f,['update','--all','--check','--no-sync','--force']);
    const text=fs.readFileSync(path.join(f.root,'skills/active/knowledge/local-tool/SKILL.md'),'utf8');
    expect(text).toContain('name: local-tool');expect(text).toContain('Reviewed upstream edit.');
  }finally{f.cleanup();}
},30000);

it('selected duplicate copies preserve rename through the printed text apply',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'duplicate-source');
    for(const folder of ['one','two'])writeSkill(path.join(source,folder),'duplicate-tool');
    reviewAndApply(f,['add',source,'--skill','duplicate-tool','--rename','selected-tool']);
    expect(fs.readFileSync(path.join(f.root,'skills/inbox/knowledge/selected-tool/SKILL.md'),'utf8')).toContain('name: selected-tool');
  }finally{f.cleanup();}
},30000);

it.each(['ingest-from','add'])('F1 %s text preview stages the Skill using its printed Next command',command=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'source with spaces');writeSkill(source,'new-tool');
    reviewAndApply(f,[command,source]);
    expect(fs.existsSync(path.join(f.root,'skills/inbox/knowledge/new-tool/SKILL.md'))).toBe(true);
  }finally{f.cleanup();}
},30000);
