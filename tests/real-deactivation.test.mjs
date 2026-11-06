// Removal must preserve the other physical destination, even with the real installer available.
import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const installer=fileURLToPath(new URL('../node_modules/skills/dist/cli.mjs',import.meta.url));
describe('removal respects physical plan boundaries',()=>{
  it.each(['claude-code','agents'])('removes %s and preserves the other physical copy',target=>{
    const workspace=createWorkspaceFixture(),home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-removal-home-'));
    try{
      const file=path.join(workspace,'skills','active','meta','sample-skill','skill.yaml');
      fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, claude-code]'));
      for(const folder of ['.agents','.claude'])fs.cpSync(path.dirname(file),path.join(home,folder,'skills','sample-skill'),{recursive:true});
      const bin=path.join(workspace,'real-installer-runner');fs.mkdirSync(bin);
      const marker=path.join(workspace,'remover-called');
      fs.writeFileSync(path.join(bin,'npx-cli.js'),`require('node:fs').writeFileSync(${JSON.stringify(marker)},'called');const {spawnSync}=require('node:child_process');const result=spawnSync(process.execPath,[${JSON.stringify(installer)},...process.argv.slice(3)],{env:process.env,encoding:'utf8'});process.stdout.write(result.stdout||'');process.stderr.write(result.stderr||'');process.exit(result.status??1);`);
      const env={...process.env,PITBOX_ROOT:workspace,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:'',XDG_CONFIG_HOME:'',CODEX_HOME:path.join(home,'.codex'),PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin,SKILLS_CLI_SPEC:'',DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',npm_config_offline:'true'};
      const run=args=>spawnSync(process.execPath,[cli,'deactivate','sample-skill','--harness',target,...args,'--json'],{env,encoding:'utf8',timeout:20000});
      const preview=run([]);expect(preview.status,preview.stdout).toBe(0);
      const result=run(['--yes','--expect',JSON.parse(preview.stdout).data.plan_ref]);
      expect(result.status,result.stdout+result.stderr).toBe(0);
      expect(fs.existsSync(marker)).toBe(false);
      const removed=target==='agents'?'.agents':'.claude',retained=target==='agents'?'.claude':'.agents';
      expect(fs.existsSync(path.join(home,removed,'skills','sample-skill'))).toBe(false);
      expect(fs.existsSync(path.join(home,retained,'skills','sample-skill','SKILL.md'))).toBe(true);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  });
});
