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

    f.apply(['requests','approve',request.request_id]);
    expect(status()).toMatchObject({status:'approved',completed:false});
    expect(fs.existsSync(installed)).toBe(false);
  }finally{
    f.cleanup();
  }
});
