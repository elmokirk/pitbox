import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isolatedCli} from '../fixtures/isolated-cli.mjs';
import {createWorkspaceFixture} from '../fixtures/workspace.mjs';
import {recordReviewed} from '../fixtures/reviewed.mjs';
import {buildConnectPlan,applyConnect} from '../../scripts/lib/connect.mjs';
import {parsePackManifest} from '../../scripts/lib/pack-ui-checks.mjs';

const repo=fileURLToPath(new URL('../..',import.meta.url));
it('Pi and OpenCode hooks and tools use the real local workspace without installing Skills',async()=>{
  const f=isolatedCli(),root=createWorkspaceFixture();
  const previous={...process.env};
  Object.assign(process.env,f.env,{PITBOX_ROOT:root});
  try{
    f.env.PITBOX_ROOT=root;
    fs.appendFileSync(path.join(root,'skills/active/meta/sample-skill/skill.yaml'),'\nenabled: false\n');
    f.run(['registry','report']);
    recordReviewed(root);
    const events={},tools=[];
    const {default:extension}=await import('../../plugins/pi/extensions/pitbox.js');
    extension({on:(name,handler)=>events[name]=handler,registerTool:tool=>tools.push(tool)});
    const prompt=await events.before_agent_start({systemPrompt:'Existing prompt'});
    expect(prompt.systemPrompt).toBe('Existing prompt\n\nPitbox registry Skills. They are not installed, '
      +'so the Skill loader of this app cannot load them. If one fits the task, read it first with the tool '
      +'pitbox_skill_detail (name: "<its name>"), then follow it:\nsample-helper: Synthetic fixture skill.');
    const search=await tools.find(t=>t.name==='pitbox_search').execute('id',{query:'sample',k:2},undefined,undefined,{cwd:f.base});
    expect(JSON.parse(search.content[0].text).command).toBe('search');
    const detail=await tools.find(t=>t.name==='pitbox_skill_detail').execute('id',{name:'sample-skill'},undefined,undefined,{cwd:f.base});
    const expected=JSON.parse(f.mcp([{method:'tools/call',params:{name:'skill_detail',arguments:{name:'sample-skill'}}}])[0].result.content[0].text);
    // Plan 0.1.1 E5: the Off Skill gives name and state only, through the plugin as through MCP.
    expect(JSON.parse(detail.content[0].text)).toEqual({name:'sample-skill',state:'off',servable:false,note:expect.any(String)});
    expect(JSON.parse(detail.content[0].text)).toEqual(expected);
    const served=await tools.find(t=>t.name==='pitbox_skill_detail')
      .execute('id',{name:'sample-helper'},undefined,undefined,{cwd:f.base});
    expect(JSON.parse(served.content[0].text))
      .toMatchObject({name:'sample-helper',state:'active',skill_md_excerpt:expect.stringContaining('# sample-helper')});
    const config=JSON.parse(fs.readFileSync(path.join(repo,'plugins/codex/mcp.json'),'utf8'));
    const request=JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{clientInfo:{name:'plugin-test'}}})+'\n';
    const mcp=spawnSync(process.execPath,config.mcpServers.pitbox.args,{cwd:f.base,env:{...f.env,PITBOX_PACKAGE:repo},input:request,encoding:'utf8',timeout:10000});
    expect(mcp.status,mcp.stderr).toBe(0);
    expect(JSON.parse(mcp.stdout).result.serverInfo.name).toBe('pitbox-mcp');
    const globalRoot=path.join(f.base,'npm-global'),fakeNpm=path.join(f.base,'npm-cli.js');
    fs.mkdirSync(path.join(globalRoot,'@pitbox'),{recursive:true});
    fs.symlinkSync(repo,path.join(globalRoot,'@pitbox','cli'),process.platform==='win32'?'junction':'dir');
    fs.writeFileSync(fakeNpm,`process.stdout.write(${JSON.stringify(globalRoot)});`);
    const lookupEnv={...f.env};delete lookupEnv.PITBOX_PACKAGE;
    // Windows treats differently cased environment keys as the same variable.
    for(const key of Object.keys(lookupEnv))if(key.toLowerCase()==='npm_execpath')delete lookupEnv[key];
    lookupEnv.npm_execpath=fakeNpm;
    const resolved=spawnSync(process.execPath,config.mcpServers.pitbox.args,{cwd:f.base,env:lookupEnv,input:request,encoding:'utf8',timeout:10000});
    expect(resolved.status,resolved.stderr).toBe(0);
    expect(JSON.parse(resolved.stdout).result.serverInfo.name).toBe('pitbox-mcp');
    const {default:opencode}=await import('../../plugins/opencode/pitbox.js');
    const plugin=await opencode.server({directory:f.base});
    const output={system:['Existing prompt']};
    await plugin['experimental.chat.system.transform']({},output);
    expect(output.system[1]).toBe(prompt.systemPrompt.split('\n\n')[1]);
    const nodeExecutable=process.execPath;
    try{
      // In packaged OpenCode, execPath is the harness binary, not Node.
      process.execPath=path.join(f.base,'opencode.exe');
      expect(JSON.parse(await plugin.tool.pitbox_search.execute({query:'sample',k:2})).command).toBe('search');
    }finally{process.execPath=nodeExecutable;}
    const openCodeDetail=JSON.parse(await plugin.tool.pitbox_skill_detail.execute({name:'sample-skill'}));
    expect(openCodeDetail).toMatchObject({name:'sample-skill',state:'off'});
    expect(openCodeDetail).toEqual(expected);
    expect(JSON.parse(await plugin.tool.pitbox_skill_detail.execute({name:'missing'})).error).toContain('unknown skill');
    expect(fs.existsSync(path.join(f.home,'.agents/skills'))).toBe(false);
  }finally{
    for(const key of Object.keys(process.env))if(!Object.hasOwn(previous,key))delete process.env[key];
    Object.assign(process.env,previous);
    fs.rmSync(root,{recursive:true,force:true});f.cleanup();
  }
});

it('OpenCode plugin connect previews, creates, repeats and preserves conflicts in XDG_CONFIG_HOME',async()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    const options={env:f.env,cwd:f.base,plugin:true};
    const plan=buildConnectPlan(f.root,'opencode',options);
    expect(f.run(['connect','opencode','--plugin']).data.configFile).toBe(plan.configFile);
    expect(plan.configFile).toBe(path.join(f.env.XDG_CONFIG_HOME,'opencode/plugins/pitbox.js'));
    expect(fs.existsSync(plan.configFile)).toBe(false);
    expect(applyConnect(f.root,'opencode',options).status).toBe('configured');
    const installed=await import(pathToFileURL(plan.configFile).href);
    expect((await installed.default.server({directory:f.base})).tool.pitbox_search.execute).toBeTypeOf('function');
    expect(applyConnect(f.root,'opencode',options).status).toBe('already');
    expect(f.run(['connect','opencode','--plugin','--yes']).actions[0].result).toBe('already configured');
    fs.writeFileSync(plan.configFile,'// another plugin');
    expect(()=>applyConnect(f.root,'opencode',options)).toThrow(/different/);
    expect(fs.readFileSync(plan.configFile,'utf8')).toBe('// another plugin');
    expect(()=>buildConnectPlan(f.root,'codex',options)).toThrow(/OpenCode/);
    fs.rmSync(plan.configFile);
    fs.rmdirSync(path.dirname(plan.configFile));
    const other=path.join(f.base,'other');fs.mkdirSync(other);
    const preserved=path.join(other,'pitbox.js');fs.writeFileSync(preserved,'// preserve');
    fs.symlinkSync(other,path.dirname(plan.configFile),process.platform==='win32'?'junction':'dir');
    expect(()=>applyConnect(f.root,'opencode',options)).toThrow(/symlink|junction/);
    expect(fs.readFileSync(preserved,'utf8')).toBe('// preserve');
  }finally{f.cleanup();}
});

it('npm pack includes native plugin runtime files without running packaging scripts',()=>{
  const f=isolatedCli();
  try{
    const result=spawnSync(process.execPath,[process.env.npm_execpath,'pack','--dry-run','--ignore-scripts','--json'],{cwd:repo,env:f.env,encoding:'utf8',timeout:60000});
    expect(result.status,result.stderr).toBe(0);
    const files=parsePackManifest(result.stdout).files.map(f=>f.path);
    for(const file of ['plugins/pi/extensions/pitbox.js','plugins/opencode/pitbox.js','plugins/hermes/plugin.json','plugins/hermes/mcp.json','plugins/hermes/skills/pitbox-registry/SKILL.md','scripts/lib/plugin-tools.mjs'])expect(files).toContain(file);
  }finally{f.cleanup();}
});
