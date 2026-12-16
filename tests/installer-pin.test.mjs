import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {expect,it} from 'vitest';
import {createSandbox,INSTALLER} from './helpers/sandbox.mjs';

const exec=promisify(execFile);

it('RISK-F7 keeps both targets and the installer lock consistent through reinstall, deactivate and remove',()=>{
  const sb=createSandbox({name:'installer-pin',unicode:true});
  try{
    const config=path.join(sb.env.XDG_CONFIG_HOME,'skills');
    fs.mkdirSync(config,{recursive:true});
    fs.writeFileSync(path.join(config,'config.yaml'),'lockfile: false\nexclude: [pin-first, pin-second]\n');

    const names=['pin-first','pin-second'];
    const targets=['claude-code','agents'];
    const foreign={source:'example/foreign',sourceType:'github',sourceUrl:'https://github.com/example/foreign'};
    fs.mkdirSync(path.dirname(sb.lockFile()),{recursive:true});
    fs.writeFileSync(sb.lockFile(),JSON.stringify({version:3,skills:{foreign},dismissed:{}}));

    const reviewed=new Map();
    const readBytes=(dir,fromWorkspace=false)=>Object.fromEntries(fs.readdirSync(dir,{recursive:true,withFileTypes:true})
      .filter(entry=>!entry.isDirectory())
      .map(entry=>path.relative(dir,path.join(entry.parentPath,entry.name)))
      .filter(file=>!fromWorkspace||file!=='skill.yaml')
      .map(file=>[file,fs.readFileSync(path.join(dir,file))]));
    const check=(installed,expectedKeys)=>{
      const {skills}=sb.readLock();
      expect(Object.keys(skills).sort()).toEqual(['foreign',...expectedKeys].sort());
      expect(skills.foreign).toEqual(foreign);
      for(const name of names){
        const entry=skills[name];
        if(entry){
          expect(entry.sourceType).toBe('local');
          expect(path.isAbsolute(entry.source)).toBe(true);
          expect(path.relative(path.join(sb.root,'registry','_install-src',name),entry.source)).toBe('');
          expect(readBytes(entry.source)).toEqual(reviewed.get(name));
        }
        for(const target of targets){
          const copy=sb.installed(target,name);
          if(installed[name]?.includes(target)){
            expect(fs.lstatSync(copy).isDirectory()).toBe(true);
            expect(readBytes(copy)).toEqual(reviewed.get(name));
          }
          else expect(fs.existsSync(copy)).toBe(false);
        }
      }
    };

    for(const name of names){
      sb.addInstalled(name,targets.join(','),{files:{'references/guide.md':`Guide for ${name}.\n`}});
      reviewed.set(name,readBytes(sb.skillDir(name),true));
    }
    check({'pin-first':targets,'pin-second':targets},names);

    sb.apply(['deactivate','pin-first','--harness','agents']);
    check({'pin-first':['claude-code'],'pin-second':targets},names);
    sb.apply(['sync','pin-first','--target','agents']);
    check({'pin-first':targets,'pin-second':targets},names);

    sb.apply(['deactivate','pin-first']);
    check({'pin-second':targets},['pin-second']);
    sb.apply(['remove','pin-second']);
    check({},[]);
  }finally{sb.cleanup();}
},120000);

it('RISK-F7 two concurrent installer adds preserve both lock entries and foreign data',async()=>{
  const sb=createSandbox({name:'installer-parallel',init:false});
  const barrier=path.join(sb.base,'barrier.cjs');
  const names=['parallel-first','parallel-second'];
  const foreign={source:'example/foreign',sourceType:'github'};
  fs.mkdirSync(path.dirname(sb.lockFile()),{recursive:true});
  fs.writeFileSync(sb.lockFile(),JSON.stringify({version:3,skills:{foreign},dismissed:{}}));
  fs.writeFileSync(barrier,`const fs=require('node:fs');
fs.writeFileSync(process.env.READY,'');
const deadline=Date.now()+15000;
const sleeper=new Int32Array(new SharedArrayBuffer(4));
while(!fs.existsSync(process.env.PEER_READY)){
  if(Date.now()>deadline)throw Error('Second installer did not start');
  Atomics.wait(sleeper,0,0,20);
}
`);
  const ready=names.map(name=>path.join(sb.base,name+'.ready'));
  const installs=[];
  try{
    const sources=names.map(name=>sb.source(name));
    const start=index=>exec(process.execPath,[
      '--require',barrier,INSTALLER,'add',sources[index],'-g','--skill',names[index],'-a','codex','claude-code','--copy','-y'
    ],{cwd:sb.base,env:{...sb.env,READY:ready[index],PEER_READY:ready[1-index]},timeout:30000});
    installs.push(start(0).then(()=>null,error=>error));
    const deadline=Date.now()+10000;
    while(!fs.existsSync(ready[0])){
      if(Date.now()>deadline)throw Error('First installer did not reach the barrier');
      await delay(20);
    }
    installs.push(start(1).then(()=>null,error=>error));
    expect(await Promise.all(installs)).toEqual([null,null]);
    const {skills}=sb.readLock();
    expect(Object.keys(skills).sort()).toEqual(['foreign',...names]);
    expect(skills.foreign).toEqual(foreign);
    for(const [index,name] of names.entries()){
      expect(path.relative(sources[index],skills[name].source)).toBe('');
      for(const target of ['agents','claude-code']){
        expect(fs.readFileSync(path.join(sb.installed(target,name),'SKILL.md')))
          .toEqual(fs.readFileSync(path.join(sources[index],'SKILL.md')));
      }
    }
  }finally{
    await Promise.all(installs);
    sb.cleanup();
  }
},45000);
