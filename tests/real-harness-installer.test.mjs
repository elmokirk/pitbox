// Execute the installed development dependency, never the research artifact or network.
import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {HARNESS_PATHS} from '../scripts/lib/harness-paths.mjs';
const installer=fileURLToPath(new URL('../node_modules/skills/dist/cli.mjs',import.meta.url));
describe('real pinned installer copy destinations',()=>{
  it.each(Object.entries(HARNESS_PATHS))('%s receives a physical copy offline',(id,entry)=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-real-installer-'));
    try{
      const source=path.join(dir,'source'),home=path.join(dir,'home'),cwd=path.join(dir,'empty');
      for(const folder of [source,home,cwd])fs.mkdirSync(folder);
      fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: installer-fixture\ndescription: Synthetic offline fixture.\n---\nBody.\n');
      const result=spawnSync(process.execPath,[installer,'add',source,'-g','--skill','installer-fixture','-a',id,'--copy','-y'],{cwd,encoding:'utf8',timeout:20000,env:{...process.env,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:'',XDG_CONFIG_HOME:'',DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',npm_config_offline:'true'}});
      expect(result.status,result.stdout+result.stderr).toBe(0);
      const destination=path.join(home,entry.global,'installer-fixture');
      expect(fs.lstatSync(destination).isSymbolicLink()).toBe(false);
      expect(fs.readFileSync(path.join(destination,'SKILL.md'),'utf8')).toBe(fs.readFileSync(path.join(source,'SKILL.md'),'utf8'));
      for(const other of new Set(Object.values(HARNESS_PATHS).map(value=>value.global)))if(other!==entry.global)expect(fs.existsSync(path.join(home,other,'installer-fixture'))).toBe(false);
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  });
});


describe('relative config paths through the Pitbox CLI',()=>{
  it('previews, installs and audits the same absolute Claude destination',()=>{
    const workspace=createWorkspaceFixture(),dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-relative-config-')));
    try{
      const home=path.join(dir,'home'),bin=path.join(dir,'runner');fs.mkdirSync(home);fs.mkdirSync(bin);
      const manifest=path.join(workspace,'skills','active','meta','sample-skill','skill.yaml');
      fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('targets: [codex, opencode]','targets: [claude-code]'));
      fs.writeFileSync(path.join(workspace,'registry','harnesses.yaml'),'harnesses:\n  claude-code: {enabled: true}\n');
      const marker=path.join(dir,'installer-env.json');
      fs.writeFileSync(path.join(bin,'npx-cli.js'),`const fs=require('node:fs');let a=process.argv.slice(process.argv[2]==='--prefix'?4:2);if(a[0]==='--prefix')a=a.slice(2);fs.writeFileSync(${JSON.stringify(marker)},JSON.stringify({claude:process.env.CLAUDE_CONFIG_DIR,xdg:process.env.XDG_CONFIG_HOME}));const r=require('node:child_process').spawnSync(process.execPath,[${JSON.stringify(installer)},...a.slice(1)],{env:process.env,stdio:'inherit'});process.exit(r.status??1);`);
      const env={...process.env,PITBOX_ROOT:workspace,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:'  relative-claude  ',XDG_CONFIG_HOME:'relative-xdg',PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin,SKILLS_CLI_SPEC:'',npm_config_offline:'true'};
      const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
      const run=args=>spawnSync(process.execPath,[cli,...args,'--json'],{env,cwd:dir,encoding:'utf8',timeout:20000});
      const preview=run(['sync','sample-skill','--target','claude-code']);
      expect(preview.status,preview.stdout).toBe(0);
      const plan=JSON.parse(preview.stdout);
      const destination=path.join(dir,'relative-claude','skills');expect(plan.plan[0].destination).toBe(destination);
      const result=run(['sync','sample-skill','--target','claude-code','--yes','--expect',plan.data.plan_ref]);
      expect(result.status,result.stdout+result.stderr).toBe(0);
      expect(JSON.parse(fs.readFileSync(marker,'utf8'))).toEqual({claude:path.join(dir,'relative-claude'),xdg:path.join(dir,'relative-xdg')});
      expect(fs.existsSync(path.join(destination,'sample-skill','SKILL.md'))).toBe(true);
      const audit=run(['harness','audit']);
      expect(JSON.parse(audit.stdout).data.skills.find(s=>s.name==='sample-skill').present).toEqual(['claude-code']);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(dir,{recursive:true,force:true});}
  });
});
