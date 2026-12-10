import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {it,expect} from 'vitest';
import {cli,isolatedCli} from './fixtures/isolated-cli.mjs';

it('uses the nearest real project, respects the home boundary and prioritizes explicit binding',()=>{
  const f=isolatedCli();
  try{
    delete f.env.PITBOX_PROJECT;
    f.run(['init',f.root,'--adopt','none','--yes']);
    const outer=path.join(f.home,'outer'),inner=path.join(outer,'inner'),outside=path.join(f.base,'outside');
    function configure(project,enabled){
      fs.mkdirSync(path.join(project,'.pitbox'),{recursive:true});
      fs.writeFileSync(path.join(project,'.pitbox/settings.json'),JSON.stringify({schema_version:1,preferences:{integration:{enabled}}}));
    }
    configure(outer,false);
    configure(inner,true);
    configure(outside,false);
    const get=(cwd,args=[])=>{
      const result=spawnSync(process.execPath,[cli,'settings','show','--effective','--json',...args],
        {cwd,env:f.env,encoding:'utf8',timeout:10000});
      expect(result.status,result.stdout+result.stderr).toBe(0);
      const {data}=JSON.parse(result.stdout);
      return [data.binding.source,data.effective['preferences.integration.enabled'].value];
    };
    expect(get(outer)).toEqual(['detected',false]);
    expect(get(inner)).toEqual(['detected',true]);
    expect(get(outside)).toEqual(['unbound',true]);
    f.env.PITBOX_PROJECT=outer;
    expect(get(inner)).toEqual(['environment',false]);
    expect(get(outer,['--project-dir',inner])).toEqual(['flag',true]);
    f.env.PITBOX_PROJECT='file%3A%2F%2F%2FQ%3A%2Fsynthetic-settings-path';
    expect(get(outer,['--project-dir',inner])).toEqual(['flag',true]);
  }finally{f.cleanup();}
});

it('blocks invalid bindings, linked directories, and malformed settings without exposing parser input',()=>{
  const f=isolatedCli();
  try{
    f.run(['init',f.root,'--adopt','none','--yes']);
    const project=path.join(f.home,'project'),link=path.join(f.home,'link'),metadata=path.join(project,'.pitbox');
    fs.mkdirSync(metadata,{recursive:true});
    fs.symlinkSync(project,link,process.platform==='win32'?'junction':'dir');
    const args={method:'tools/call',params:{name:'registry_status',arguments:{}}};
    for(const binding of [link,'relative-project','',encodeURIComponent('file:///Q:/synthetic-settings-path')]){
      f.env.PITBOX_PROJECT=binding;
      const reply=f.mcp([args])[0].result;
      expect(reply.isError).toBe(true);
      expect(JSON.parse(reply.content[0].text)).toMatchObject({code:'invalid-project-binding',source:'environment',hint:expect.any(String)});
      expect(reply.content[0].text).not.toMatch(/synthetic-settings-path|relative-project/);
    }
    f.env.PITBOX_PROJECT=project;
    const file=path.join(metadata,'settings.local.json');
    for(const content of [
      '{"preferences":{"example": "file:///Q:/synthetic-settings-path"',
      JSON.stringify({schema_version:1,preferences:{integration:{enabled:' FaLsE! '}}})
    ]){
      fs.writeFileSync(file,content);
      const reply=f.mcp([args])[0].result;
      expect(reply.isError).toBe(true);
      expect(JSON.parse(reply.content[0].text)).toMatchObject({code:'invalid-manifest',source:'local',hint:expect.any(String)});
      expect(reply.content[0].text).not.toMatch(/synthetic-settings-path|FaLsE/);
    }
    fs.rmSync(file);
    const target=path.join(project,'ordinary.json');
    fs.writeFileSync(target,JSON.stringify({schema_version:1,preferences:{}}));
    fs.linkSync(target,file);
    expect(JSON.parse(f.mcp([args])[0].result.content[0].text)).toMatchObject({code:'invalid-manifest',source:'local'});
  }finally{f.cleanup();}
});
