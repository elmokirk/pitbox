import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const server=fileURLToPath(new URL('../scripts/mcp-server.mjs',import.meta.url));
const roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});

// The workspace has no scripts/: the server runs the package CLI against it, and search echoes query and k.
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-mcp-refactor-'));
  roots.push(root);
  fs.mkdirSync(path.join(root,'registry'));
  fs.mkdirSync(path.join(root,'agents','a1'),{recursive:true});
  fs.writeFileSync(path.join(root,'agents','a1','agent.yaml'),'name: a1\n');
  fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
  fs.writeFileSync(path.join(root,'registry','harnesses.yaml'),'harnesses: {}\n');
  return root;
}

async function callTool(root,name,args){
  const child=spawn(process.execPath,[server],{env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
  try{
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})+'\n');
    const line=await new Promise(resolve=>child.stdout.once('data',resolve));
    return JSON.parse(JSON.parse(line.toString()).result.content[0].text);
  }finally{child.kill();}
}

describe('registry_search argument handling',()=>{
  it('drops option-looking tokens',async()=>{
    const out=await callTool(fixture(),'registry_search',{query:'foo --json -x bar'});
    expect(out.ok).toBe(true);
    // Plan 0.1.1 E5: the reply no longer echoes the query; it carries only what the review gate lets through.
    expect(out.data).toMatchObject({k:5});
    expect(out.data).not.toHaveProperty('query');
  });

  it.each([[0,5],[-3,1],[1000,50],[2.9,2]])('clamps k=%s to %s',async(k,expected)=>{
    const out=await callTool(fixture(),'registry_search',{query:'foo',k});
    expect(out.data.k).toBe(expected);
  });

  it.each(['7','abc'])('rejects string k=%s',async k=>{
    const out=await callTool(fixture(),'registry_search',{query:'foo',k});
    expect(out).toMatchObject({code:'invalid-arguments',message:expect.stringContaining('arguments.k must be a number')});
  });
});

describe('propose_skill file paths',()=>{
  it.each(['a:b.md','docs/CON','a//b.md','a/b./c.md','a\b.md','.'])('rejects %s',async bad=>{
    const root=fixture();
    const out=await callTool(root,'propose_skill',{
      name:'sample',description:'d',agent:'a1',files:[{path:'SKILL.md',content:'# s'},{path:bad,content:'x'}]
    });
    expect(out.error).toContain('invalid file path');
    expect(fs.existsSync(path.join(root,'registry','_requests'))).toBe(false);
  });
});
