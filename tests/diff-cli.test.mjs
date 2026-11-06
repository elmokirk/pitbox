import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {hashTree} from '../scripts/lib/hashing.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
describe('pitbox diff CLI',()=>{
  it('compares each explicit install target independently and keeps codex on shared agents',()=>{
    const root=createWorkspaceFixture(),home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'diff-targets-')));
    try{
      const workspace=path.join(root,'skills/active/meta/sample-skill');
      const locations={agents:'.agents/skills','claude-code':'.claude/skills',pi:'.pi/agent/skills',opencode:'.config/opencode/skills',cursor:'.cursor/skills','github-copilot':'.copilot/skills'};
      for(const [id,relative] of Object.entries(locations)){
        const installed=path.join(home,relative,'sample-skill');
        fs.cpSync(workspace,installed,{recursive:true});
        fs.writeFileSync(path.join(installed,'target.txt'),`Distinct copy for ${id}\n`);
      }
      const env={...process.env,HOME:home,USERPROFILE:home,PITBOX_ROOT:root,CLAUDE_CONFIG_DIR:path.join(home,'.claude'),XDG_CONFIG_HOME:path.join(home,'.config')};
      const run=(...args)=>spawnSync(process.execPath,[cli,'diff','sample-skill',...args,'--json'],{cwd:root,env,encoding:'utf8'});
      const before=[hashTree(root),hashTree(home)];
      for(const id of [...Object.keys(locations),'codex']){
        const folder=id==='codex'?'agents':id;
        const installed=path.join(home,locations[folder],'sample-skill');
        const result=run('--target',id);
        expect(result.status,result.stdout+result.stderr).toBe(0);
        const data=JSON.parse(result.stdout).data;
        expect(data.compared).toEqual({target:id,path:installed});
        expect(data.files.find(file=>file.path==='target.txt').hunks.join('\n')).toContain(`Distinct copy for ${folder}`);
        expect(JSON.parse(run('--path',installed).stdout).data.files).toEqual(data.files);
      }
      expect(run('--target','unknown').status).toBe(1);
      expect(run('--target','pi','--path',workspace).status).toBe(1);
      fs.renameSync(path.join(home,locations.pi,'sample-skill'),path.join(home,locations.pi,'other-skill'));
      const missingBefore=hashTree(home),missing=run('--target','pi');
      expect(missing.status).toBe(1);
      expect(missing.stdout).toContain('not installed in pi');
      expect(hashTree(home)).toBe(missingBefore);
      fs.renameSync(path.join(home,locations.pi,'other-skill'),path.join(home,locations.pi,'sample-skill'));
      expect([hashTree(root),hashTree(home)]).toEqual(before);
      expect(fs.existsSync(path.join(root,'registry/operations.jsonl'))).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  });
  it('resolves targets from harness paths, shows both locations and mtimes, and never writes',()=>{
    const root=createWorkspaceFixture(),home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'diff-home-')));
    try{
      const workspace=path.join(root,'skills/active/meta/sample-skill'),installed=path.join(home,'.agents/skills/sample-skill');
      fs.mkdirSync(installed,{recursive:true});fs.cpSync(workspace,installed,{recursive:true});
      fs.writeFileSync(path.join(installed,'new.txt'),'added\n');fs.writeFileSync(path.join(workspace,'gone.txt'),'removed\n');
      fs.writeFileSync(path.join(workspace,'picture.bin'),Buffer.from([0,1]));fs.writeFileSync(path.join(installed,'picture.bin'),Buffer.from([0,2]));
      fs.appendFileSync(path.join(installed,'SKILL.md'),'Changed outside Pitbox\n');
      const stamp=new Date('2020-01-01T00:00:00Z');for(const file of fs.readdirSync(workspace))fs.utimesSync(path.join(workspace,file),stamp,stamp);
      const env={...process.env,HOME:home,USERPROFILE:home,PITBOX_ROOT:root};
      const run=(...args)=>spawnSync(process.execPath,[cli,'diff',...args,'--json'],{cwd:root,env,encoding:'utf8'});
      const before=fs.readFileSync(path.join(workspace,'SKILL.md'));
      const result=run('sample-skill','--target','agents');expect(result.status,result.stdout).toBe(0);
      const data=JSON.parse(result.stdout).data;
      expect(data.workspace.path).toBe(workspace);expect(data.compared.path).toBe(installed);
      expect(data.newer).toBe('compared');expect(data.total_changed_lines).toBe(3);
      expect(data.files.find(f=>f.path==='SKILL.md')).toMatchObject({status:'changed',lines_added:1,lines_removed:0,mtime_workspace:stamp.toISOString()});
      expect(data.files.find(f=>f.path==='picture.bin')).toMatchObject({status:'changed',binary:true});
      expect(JSON.parse(run('sample-skill','--path',installed).stdout).data.files).toEqual(data.files);
      expect(run('sample-skill','--target','unknown').status).toBe(1);
      expect(run('sample-skill','--target','agents','--path',installed).status).toBe(1);
      expect(fs.readFileSync(path.join(workspace,'SKILL.md'))).toEqual(before);
      expect(fs.existsSync(path.join(root,'registry/operations.jsonl'))).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  });
});
