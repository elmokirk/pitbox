import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {afterEach,expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';

const fixtures=[];
afterEach(()=>{for(const f of fixtures.splice(0))f.cleanup();});
const names=['alpha-tool','beta-tool','gamma-tool'];

function rootlessSource(){
  const f=isolatedCli();fixtures.push(f);
  f.apply(['init',f.root,'--adopt','none']);
  const source=path.join(f.base,'tool-collection');
  for(const name of names)writeSkill(path.join(source,name),name);
  return {f,source};
}
// Text mode as an agent or script runs it: stdin is a pipe. tty: a --import hook reports stdin and stdout as a terminal.
function text(f,args,{tty=false}={}){
  let env=f.env;
  if(tty){
    const hook=path.join(f.base,'tty.mjs');
    fs.writeFileSync(hook,'process.stdin.isTTY=true;process.stdout.isTTY=true;\n');
    env={...f.env,NODE_OPTIONS:`${f.env.NODE_OPTIONS||''} --import=${pathToFileURL(hook).href}`.trim()};
  }
  const result=spawnSync(process.execPath,[cli,...args],{cwd:f.base,env,input:'',encoding:'utf8',timeout:60000});
  expect(result.status,result.stdout+result.stderr).toBe(0);
  return result.stdout;
}
// A GitHub Source: Git insteadOf routes the GitHub URL to a local repository; only the file protocol is allowed.
function githubSource(f,source){
  const git=(...args)=>expect(spawnSync('git',args,{cwd:source,env:f.env,encoding:'utf8'}).status).toBe(0);
  git('init','-q');git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-qm','Fixture');
  const url='https://github.com/example/tool-collection';
  Object.assign(f.env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(source).href}.insteadOf`,GIT_CONFIG_VALUE_0:url,GIT_ALLOW_PROTOCOL:'file'});
  return url;
}

// AC1: a rootless multi-Skill Source (folder or GitHub) stages flat with one Source key in text, terminal and JSON mode; no Library prompt, no generated router.
it.each(['text','tty','json','github'])('stages a rootless Source as separate Skills with one Source key (%s)',mode=>{
  const {f,source}=rootlessSource();
  const args=['add',mode==='github'?githubSource(f,source):source];
  if(['text','tty'].includes(mode)){
    const preview=text(f,args,{tty:mode==='tty'});
    // The terminal run reaches the one reviewed confirmation, never a Library choice.
    if(mode==='tty')expect(preview).toMatch(/\[y\/N\]/);
    expect(preview).not.toMatch(/Library candidate|Choice \[1\/2\/3\]|bundle router/);
    const ref=preview.match(/--expect ([0-9a-f]{64})/)?.[1];
    expect(ref,preview).toBeTruthy();
    text(f,[...args,'--yes','--expect',ref]);
  }else{
    const preview=f.run(args);
    expect(preview.plan.filter(item=>item.type==='stage').map(item=>item.target).sort()).toEqual(names);
    expect(preview.warnings.map(warning=>warning.type)).not.toContain('auto-flat-staging');
    f.run([...args,'--yes','--expect',preview.data.plan_ref]);
  }
  f.run(['registry','report']);
  const rows=JSON.parse(fs.readFileSync(path.join(f.root,'registry/install-status.json'),'utf8')).skills;
  const staged=rows.filter(row=>names.includes(row.name)||/-library$/.test(row.name));
  expect(staged.map(row=>row.name).sort()).toEqual(names);
  expect(new Set(staged.map(row=>row.source_id)).size).toBe(1);
  const [id,label]=mode==='github'?['github:example/tool-collection','example/tool-collection']:[expect.stringMatching(/^folder:[0-9a-f]{16}$/),'tool-collection'];
  expect(staged.map(row=>[row.source_id,row.source_label,row.library])).toEqual(names.map(()=>[id,label,null]));
  expect(fs.readdirSync(source).filter(name=>name!=='.git').sort()).toEqual(names);
});

// A second --skill would silently drop the first; the CLI refuses and names the whole-Source route.
it.each(['add','ingest-from'])('%s refuses a repeated --skill',command=>{
  const {f,source}=rootlessSource();
  const result=spawnSync(process.execPath,[cli,command,source,'--skill','alpha-tool','-s','beta-tool','--json'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:60000});
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).errors[0]).toEqual({code:'invalid-arguments',message:'add and ingest-from take one --skill per call.',
    hint:'Use one --skill per call; to bring a whole Source use --install, then turn off what you do not need.'});
});
