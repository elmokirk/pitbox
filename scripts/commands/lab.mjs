// pitbox lab: Skill Lab status, setup, doctor and engine pass-through.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fail,report,previewOrConfirm,PACKAGE_DIR} from '../lib/cli/core.mjs';

export function pythonCommand(){
  for(const c of ['python3','python']){
    const r=spawnSync(c,['-c','import sys; print(sys.version_info.major,sys.version_info.minor)'],{encoding:'utf8'});
    if(r.status===0){
      const [a,b]=(r.stdout||'').trim().split(/\s+/).map(Number);
      if(a>3||(a===3&&b>=11))return c;
    }
  }
  return null;
}

// Skill Lab runs from a source checkout only; the npm package does not ship the engine.
export const SKILL_LAB_DIR=path.join(PACKAGE_DIR,'scripts','skill-lab');

export const SKILL_LAB_ENGINE=path.join(SKILL_LAB_DIR,'skilllab.py');

export const SKILL_LAB_BRANCHES=new Set([
  'register','define-eval','audit-eval','baseline','run','compare','judge','validate-judge',
  'promote','reflect','learn','lessons','improve','modes','health','runs'
]);

export function skillLabEngineVersion(){
  try{return /__version__ = "([^"]+)"/.exec(fs.readFileSync(path.join(SKILL_LAB_DIR,'skill_lab','__init__.py'),'utf8'))?.[1]||null;}catch{return null;}
}

export function skillLabConfigPath(){
  return process.env.SKILL_LAB_CONFIG||path.join(process.env.HOME||process.env.USERPROFILE||'','.skill-lab','config.toml');
}

export function labAdapterCommand(py,file){
  return `"${py}" "${path.join(SKILL_LAB_DIR,'runners',file).split(path.sep).join('/')}"`;
}

export function requireSkillLabEngine(){
  if(!fs.existsSync(SKILL_LAB_ENGINE))fail('Skill Lab is not part of Pitbox v0.1. See the roadmap.');
}

export function spawnSkillLab(argv,spawnOptions){
  requireSkillLabEngine();
  const py=pythonCommand();
  if(!py)fail('Python 3.11+ required for Skill Lab');
  return spawnSync(py,[SKILL_LAB_ENGINE,...argv],{...spawnOptions,shell:false,env:process.env});
}

export function runSkillLab(branch,extra=[],jsonMode=false){
  const output=jsonMode?{encoding:'utf8'}:{stdio:'inherit'};
  const result=spawnSkillLab([branch,...extra],{...output,timeout:120000});
  if((result.status??1)!==0)fail(`Skill Lab ${branch} failed (${result.status}): ${String(result.stderr||result.error?.message||'').slice(-500)}`);
  return result;
}

export async function labCommand(sub,argsRest,opts){
  requireSkillLabEngine();
  if(sub==='status'){
    const python=pythonCommand();
    const engine=fs.existsSync(SKILL_LAB_ENGINE)?skillLabEngineVersion():null;
    const config=skillLabConfigPath();
    const errors=[];
    if(!python)errors.push({code:'python-missing',message:'Python 3.11+ required'});
    if(!engine)errors.push({code:'skill-lab-missing',message:`Skill Lab engine missing at ${SKILL_LAB_ENGINE}`});
    const configPresent=fs.existsSync(config);
    const lines=[
      `${python?'PASS':'FAIL'} python ${python||'3.11+ missing'}`,
      `${engine?'PASS':'FAIL'} skill-lab engine ${engine||'missing'}`,
      `${configPresent?'PASS':'INFO'} config ${config}${configPresent?'':' (not initialized)'}`
    ];
    const data={python,engine_version:engine,skill_version:engine,engine_path:SKILL_LAB_ENGINE,config_present:configPresent};
    report(opts,{command:'lab status',errors,data},lines);
    if(errors.length)process.exitCode=1;
    return;
  }
  if(sub==='setup'){
    const py=pythonCommand();
    if(!py)fail('Python 3.11+ required for Skill Lab setup');
    const config=skillLabConfigPath(),dataDir=path.dirname(config);
    if(fs.existsSync(config)&&!opts.force){
      fail(`Skill Lab is already configured at ${config}. Re-run with --force to re-activate the shipped adapters (a backup is kept).`);
    }
    const target=`${dataDir} (runner + optimizer: shipped Claude Code adapters)`;
    const detail=fs.existsSync(config)?'existing config is backed up and replaced':'new local state outside Git';
    const preview={command:'lab setup',plan:[{type:'activate-lab',target,detail}]};
    if(await previewOrConfirm(opts,preview,`Activate Skill Lab in ${dataDir} with the shipped adapters?`)!=='apply')return;
    let backup=null;
    if(fs.existsSync(config)){backup=`${config}.bak-${Date.now()}`;fs.copyFileSync(config,backup);}
    const setupArgs=['--data-dir',dataDir.split(path.sep).join('/'),'--runner-command',labAdapterCommand(py,'opencode_runner.py'),
      '--mutator-command',labAdapterCommand(py,'claude_optimizer.py'),'--reflector-command',labAdapterCommand(py,'claude_optimizer.py'),
      '--timeout-seconds','22000',...(backup?['--force']:[])];
    const result=runSkillLab('setup',setupArgs,opts.json);
    report(opts,
      {command:'lab setup',actions:[{type:'activate-lab',target,result:'activated'}],data:{config,backup,output:String(result.stdout||'').trim()}},
      `PASS Skill Lab activated (${config})${backup?`; previous config kept at ${backup}`:''}`
    );
    return;
  }
  if(sub==='doctor'){
    const result=runSkillLab('doctor',[],opts.json);
    report(opts,{command:'lab doctor',data:{output:String(result.stdout||'').trim()}},[]);
    return;
  }
  fail('Unknown command. Run pitbox help.');
}
