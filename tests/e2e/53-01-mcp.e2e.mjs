import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {isolatedCli} from '../fixtures/isolated-cli.mjs';

const tool=(f,name,args={})=>{
  const [reply]=f.mcp([{method:'tools/call',params:{name,arguments:args}}]);
  expect(reply.error).toBeUndefined();
  return JSON.parse(reply.result.content[0].text);
};

it('discovers a Skill and queues sync for separate owner approval and apply',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    const installed=path.join(f.env.CLAUDE_CONFIG_DIR,'skills','pitbox');
    const report=path.join(f.root,'registry','install-status.json');
    const matches=tool(f,'registry_search',{query:'pitbox'}).data.results;
    expect(matches).toContainEqual(expect.objectContaining({name:'pitbox'}));
    const detail=tool(f,'skill_detail',{name:'pitbox'});
    expect(detail).toMatchObject({name:'pitbox',lifecycle:'active',installed_in:[]});

    const sync={action:'sync',skill:detail.name,targets:['claude-code']};
    const [invalid]=f.mcp([{method:'tools/call',params:{name:'lifecycle_request',arguments:{...sync,target:'claude-code'}}}]);
    expect(invalid.result.isError).toBe(true);
    expect(JSON.parse(invalid.result.content[0].text)).toMatchObject({code:'invalid-arguments',message:expect.stringContaining('arguments contains an unsupported field')});
    const queue=path.join(f.root,'registry','_requests');
    expect(fs.existsSync(queue)?fs.readdirSync(queue):[]).toEqual([]);

    const request=tool(f,'lifecycle_request',sync);
    expect(request).toMatchObject({queued:true,request_id:expect.any(String)});
    const status=()=>tool(f,'request_status',{id:request.request_id});
    expect(status()).toMatchObject({status:'pending',action:'sync',skill:'pitbox',completed:false});
    expect(fs.existsSync(installed)).toBe(false);
    expect(fs.existsSync(report)).toBe(false);

    // Plan 0.1.1 D3 and E7: the owner's approval applies the reviewed sync; request_status reports it.
    f.apply(['requests','approve',request.request_id]);
    expect(status()).toMatchObject({status:'approved',completed:true,result:'applied'});
    expect(fs.existsSync(installed)).toBe(true);
  }finally{
    f.cleanup();
  }
});

// Plan 0.1.1 E5 and E1: an agent reads a reviewed Skill whole without installing it, and help all lists every command.
it('reads the reviewed operator Skill with full and file, refuses its manifest, and help all lists every command',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    const full=tool(f,'skill_detail',{name:'pitbox',full:true});
    expect(full).toMatchObject({name:'pitbox',state:'active',skill_md:expect.stringContaining('references/install.md')});
    expect(full.files.map(file=>file.path)).toEqual(expect.arrayContaining(['SKILL.md','references/install.md']));
    expect(full.files.map(file=>file.path)).not.toContain('skill.yaml');
    expect(tool(f,'skill_detail',{name:'pitbox',file:'references/install.md'})).toMatchObject({file:'references/install.md',
      content:expect.stringContaining('# Install')});
    const [manifest]=f.mcp([{method:'tools/call',params:{name:'skill_detail',arguments:{name:'pitbox',file:'skill.yaml'}}}]);
    expect(JSON.parse(manifest.result.content[0].text)).toMatchObject({code:'file-not-served'});
    expect(fs.existsSync(path.join(f.env.CLAUDE_CONFIG_DIR,'skills','pitbox'))).toBe(false);
    const all=JSON.stringify(f.run(['help','all']).data.sections);
    for(const command of ['init','add','harness audit','diff','update','remove','restore','connect','metadata-sync','ops log'])
      expect(all).toContain(command);
  }finally{
    f.cleanup();
  }
});
