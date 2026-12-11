import {describe,it,expect,afterEach} from 'vitest';
import {parse} from 'yaml';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {HARNESS_PATHS} from '../scripts/lib/harness-paths.mjs';
import {COMMAND_TIERS} from '../scripts/lib/cli/help.mjs';
import {REGISTRY_REMINDER,LOCAL_REGISTRY_REMINDER,pluginSearch} from '../scripts/lib/plugin-tools.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(repo,file),'utf8');
const json=file=>JSON.parse(read(file));

describe('native plugins',()=>{
  it('operator Skill describes proposal writes and decision-only approvals truthfully',()=>{
    const original=fs.readFileSync(path.join(repo,'examples/skills/pitbox/SKILL.md'));
    for(const harness of ['claude-code','codex'])expect(fs.readFileSync(path.join(repo,'plugins',harness,'skills/pitbox/SKILL.md')).equals(original)).toBe(true);
    const text=original.toString('utf8');
    expect(text).toContain('approving a proposal applies its files after the reviewed plan');
    expect(text).toContain('lifecycle and sync approvals record the decision and name the next command');
    expect(text).toContain('General agents -> '+String.fromCharCode(96)+'agents'+String.fromCharCode(96));
    expect(text).not.toContain('records a decision only');
    const manifest=parse(read('examples/skills/pitbox/skill.yaml'));
    expect(parse(text.split('---\n')[1]).metadata.version).toBe(manifest.version);
  });
  it('operator Skill lists current harness IDs and all stable commands',()=>{
    const text=read('examples/skills/pitbox/SKILL.md');
    const ids=[...text.match(/^Target IDs: (.+)$/m)[1].split(' (')[0].matchAll(/`([^`]+)`/g)].map(match=>match[1]);
    expect(ids.every(id=>id==='agents'||Object.hasOwn(HARNESS_PATHS,id))).toBe(true);
    const stable=[...text.match(/stable` \((.+?)\), `advanced/m)[1].matchAll(/`([^`]+)`/g)].map(match=>match[1]);
    expect(stable.sort()).toEqual(Object.keys(COMMAND_TIERS).filter(id=>COMMAND_TIERS[id]==='stable').sort());
    expect(text).toContain('request_status');
    expect(text).toContain('Pi-only');
    expect(text).toContain('installiere den Skill <github-url>');
    expect(text).toContain('install this skill');
    expect(text).toContain('`pitbox add <src> --install <targets>`');
    expect(text).toContain('else the current agent (ask only if ambiguous)');
    expect(text).toContain('A clear user request is consent');
    expect(text).toContain('`pitbox adopt <name> --activate`');
    expect(text).toContain('`pitbox update <skill> --from <installed-dir>`');
    expect(text).toContain('If `pitbox` is not on PATH, tell the user and ask before falling back.');
  });
  it('names only available local tools in reminders',()=>{
    expect(REGISTRY_REMINDER).toContain('use lifecycle_request for registry installs and request_status for follow-up');
    expect(LOCAL_REGISTRY_REMINDER).toContain('(pitbox_search, then pitbox_skill_detail)');
    expect(LOCAL_REGISTRY_REMINDER).not.toMatch(/\b(?:lifecycle_request|request_status|registry_search|skill_detail)\b/);
    expect(LOCAL_REGISTRY_REMINDER).toContain('finding one does not authorize installation');
    for(const text of [REGISTRY_REMINDER,LOCAL_REGISTRY_REMINDER]){
      expect(text).toContain('The pitbox CLI works without MCP');
      expect(text).toContain('preview `pitbox add <src> --install <targets>`');
      expect(text).toContain('default: current agent');
      expect(text).toContain('`pitbox adopt <name> --activate`');
      expect(text).toContain('`pitbox update <skill> --from <installed-dir>`');
      expect(text).toContain('confirm before `--yes --expect <plan_ref>`');
      expect(text).toContain('If pitbox is not on PATH, tell the user and ask before falling back.');
    }
    expect(()=>pluginSearch({query:null})).toThrow(/query/);
  });
  for(const [harness,folder,variable] of [['claude-code','.claude-plugin','CLAUDE_PLUGIN_ROOT'],['codex','.codex-plugin','PLUGIN_ROOT']]){
    it(`${harness}: manifest, identical Skill and exact SessionStart output`,()=>{
      const prefix=`plugins/${harness}`;
      const manifest=json(`${prefix}/${folder}/plugin.json`);
      for(const key of ['name','version','description','author','license','keywords'])expect(manifest[key]).toBeTruthy();
      expect(manifest.name).toBe('pitbox');
      expect(manifest.version).toBe(json('package.json').version);
      // Compare text, not bytes: a Windows checkout may convert line endings per file.
      const text=file=>fs.readFileSync(path.join(repo,file),'utf8').replaceAll('\r\n','\n');
      expect(text(path.join(prefix,'skills/pitbox/SKILL.md'))).toBe(text('examples/skills/pitbox/SKILL.md'));
      const [hook]=json(`${prefix}/hooks/hooks.json`).hooks.SessionStart;
      expect(Object.keys(json(`${prefix}/hooks/hooks.json`).hooks)).toEqual(['SessionStart']);
      expect(hook.matcher).toBe('startup|resume|clear|compact');
      expect(hook.hooks[0].command).toContain('${'+variable+'}');
      const result=spawnSync(process.execPath,[path.join(repo,prefix,'scripts/session-context.mjs')],{encoding:'utf8'});
      expect(result.status).toBe(0);
      expect(result.stdout).toBe(REGISTRY_REMINDER+'\n');
      expect(result.stderr).toBe('');
    });
  }
  it('marketplaces resolve and Codex MCP is typed stdio',()=>{
    expect(fs.existsSync(path.join(repo,json('.claude-plugin/marketplace.json').plugins[0].source))).toBe(true);
    const entry=json('.agents/plugins/marketplace.json').plugins[0];
    expect(entry.policy.installation).toBe('AVAILABLE');
    expect(entry.category).toBeTruthy();
    expect(fs.existsSync(path.join(repo,entry.source.path,'.codex-plugin/plugin.json'))).toBe(true);
    const server=json('plugins/codex/mcp.json').mcpServers.pitbox;
    expect(server.type).toBe('stdio');
    expect(server.command).toBe('node');
    expect(server.args.join(' ')).not.toContain('${');
  });
  it('Hermes: portable manifest and only Skill/MCP components',()=>{
    const prefix='plugins/hermes';
    const manifest=json(prefix+'/plugin.json');
    expect(manifest).toEqual({
      $schema:'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name:'pitbox',version:json('package.json').version,
      description:expect.any(String),author:{name:json('package.json').author.split(' (')[0]},license:'MIT',
      homepage:'https://github.com/elmokirk/pitbox',repository:'https://github.com/elmokirk/pitbox'
    });
    expect(manifest.description.length).toBeGreaterThan(0);
    expect(fs.readdirSync(path.join(repo,prefix)).sort()).toEqual(['mcp.json','plugin.json','skills']);
    expect(fs.readdirSync(path.join(repo,prefix,'skills'))).toEqual(['pitbox-registry']);
    const skill=read(prefix+'/skills/pitbox-registry/SKILL.md').replaceAll('\r\n','\n');
    const [,frontmatter,body]=skill.split('---\n');
    expect(parse(frontmatter)).toEqual({name:'pitbox-registry',description:expect.any(String)});
    expect(body.trim()).toBe(REGISTRY_REMINDER);
    const config=json(prefix+'/mcp.json');
    expect(Object.keys(config).sort()).toEqual(['$schema','mcpServers']);
    expect(config.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
    expect(Object.keys(config.mcpServers)).toEqual(['pitbox']);
    const {env,...server}=config.mcpServers.pitbox;
    expect(env).toEqual({PITBOX_ROOT:'${PITBOX_ROOT}',PITBOX_PACKAGE:'${PITBOX_PACKAGE}'});
    const hint='Pitbox CLI not found. Install it with npm install -g @pitbox/cli (or npm link in a Pitbox checkout), then restart Hermes. If you use Volta, pnpm or bun, set PITBOX_PACKAGE to the pitbox package folder.';
    const codex=json('plugins/codex/mcp.json').mcpServers.pitbox;
    expect(server).toEqual({...codex,args:codex.args.map(arg=>arg
      .replace('Set PITBOX_PACKAGE to the installed Pitbox package folder',hint)
      .replace('Pitbox CLI not found. Set PITBOX_PACKAGE to its package folder.',hint).replaceAll('restart Codex','restart Hermes'))});
    expect(json('package.json').files).toContain('plugins/hermes/');
  });
  it('Hermes: missing CLI exits with the complete install hint',()=>{
    const server=json('plugins/hermes/mcp.json').mcpServers.pitbox;
    const result=spawnSync(process.execPath,server.args,{
      env:{...process.env,PITBOX_PACKAGE:path.join(repo,'no-such-package')},
      input:'',encoding:'utf8',timeout:10000,shell:false,windowsHide:true
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.trim()).toBe('Pitbox CLI not found. Install it with npm install -g @pitbox/cli (or npm link in a Pitbox checkout), then restart Hermes. If you use Volta, pnpm or bun, set PITBOX_PACKAGE to the pitbox package folder.');
  });
  it('Pi declares extensions without a bundled Skill',()=>{
    const pkg=json('package.json');
    expect(pkg.keywords).toContain('pi-package');
    expect(pkg.pi).toEqual({extensions:['./plugins/pi/extensions']});
    for(const folder of ['plugins/pi/','.agents/plugins/'])expect(pkg.files).toContain(folder);
    expect(fs.readdirSync(path.join(repo,pkg.pi.extensions[0]))).toEqual(['pitbox.js']);
    expect(read('plugins/pi/extensions/pitbox.js')).toContain('export default function pitbox(pi)');
    const marketplace=json('.agents/plugins/marketplace.json');
    expect(json(path.join(marketplace.plugins[0].source.path,'.codex-plugin/plugin.json')).name).toBe('pitbox');
    expect(fs.existsSync(path.join(repo,'plugins/pi/skills'))).toBe(false);
    // The export policy belongs to the source checkout, not the exported product.
    if(fs.existsSync(path.join(repo,'export-allowlist.txt')))expect(read('export-allowlist.txt')).toContain('.agents/plugins/**');
  });
});

const temps=[];
afterEach(()=>{for(const dir of temps.splice(0))fs.rmSync(dir,{recursive:true,force:true});});
it.each(['fallback','explicit','ancestor','missing','invalid'])('local tools discover %s workspace from an ordinary project',mode=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-plugin-'));temps.push(base);
  const home=path.join(base,'home'),project=path.join(base,'project');
  fs.mkdirSync(home);fs.mkdirSync(project);
  const workspace=createWorkspaceFixture();temps.push(workspace);
  if(['fallback','invalid'].includes(mode))fs.cpSync(workspace,path.join(home,'pitbox'),{recursive:true});
  const cwd=mode==='ancestor'?path.join(workspace,'project'):project;fs.mkdirSync(cwd,{recursive:true});
  const script=`import {pluginSearch,pluginSkillDetail} from ${JSON.stringify(new URL('../scripts/lib/plugin-tools.mjs',import.meta.url).href)};
    for(const call of [()=>pluginSearch({query:'sample'}),()=>pluginSkillDetail({name:'sample-skill'})]){
      try{console.log(JSON.stringify(call()));}catch(error){console.log(JSON.stringify({error:error.message}));}
    }`;
  const probe=spawnSync(process.execPath,['--input-type=module','-e',script],{cwd,encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:path.join(home,'.claude'),XDG_CONFIG_HOME:path.join(home,'.config'),PITBOX_ROOT:mode==='explicit'?workspace:mode==='invalid'?path.join(base,'missing'):''}});
  expect(probe.status,probe.stderr).toBe(0);
  const [search,detail]=probe.stdout.trim().split('\n').map(line=>JSON.parse(line));
  if(['missing','invalid'].includes(mode))for(const out of [search,detail])expect(out.error).toBe('No Pitbox workspace found. Run pitbox init, or set PITBOX_ROOT.');
  else{expect(search.ok).toBe(true);expect(detail.name).toBe('sample-skill');}
});
it('launchers explain installation and alternative package managers',()=>{
  for(const [file,harness] of [['plugins/claude-code/scripts/start-mcp.mjs','Claude Code'],['plugins/codex/mcp.json','Codex']]){
    expect(read(file)).toContain(`Pitbox CLI not found. Install it with npm install -g @pitbox/cli (or npm link in a Pitbox checkout), then restart ${harness}. If you use Volta, pnpm or bun, set PITBOX_PACKAGE to the pitbox package folder.`);
    expect(read(file)).not.toContain('once published');
  }
});
