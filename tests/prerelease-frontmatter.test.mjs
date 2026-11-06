import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {tempDir,removeTemps,runCli} from './fixtures/stranger.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url)),roots=[];
const malformed=name=>`---\nname: ${name}\ndescription: Use it: for x\n---\nExample.\n`;
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});removeTemps();});

describe('frontmatter diagnostics',()=>{
  it('reports frontmatter reasons and continues metadata-sync',()=>{
    const root=createWorkspaceFixture();roots.push(root);const home=tempDir();
    const bad=path.join(root,'skills/active/meta/sample-skill/SKILL.md');
    const good=path.join(root,'skills/active/meta/sample-helper/SKILL.md');
    fs.writeFileSync(bad,malformed('sample-skill'));
    fs.writeFileSync(good,'\uFEFF'+fs.readFileSync(good,'utf8'));
    const diagnostic=/skills\/active\/meta\/sample-skill\/SKILL\.md: invalid SKILL\.md frontmatter: .*line \d+, column \d+/s;
    for(const args of [['validate'],['status','--json'],['update','sample-skill','--yes','--json']]){
      const result=runCli(cli,root,args,home);
      expect(result.status).toBe(1);expect(result.stdout+result.stderr).toMatch(diagnostic);
    }
    const result=runCli(cli,root,['metadata-sync','--all','--yes','--json'],home),json=JSON.parse(result.stdout);
    expect(result.status).toBe(1);expect(json.ok).toBe(false);
    expect(json.errors.map(error=>error.message).join('\n')).toMatch(diagnostic);
    expect(json.actions).toEqual([{type:'mirror',target:'sample-helper',result:'updated'}]);
    // A legacy manifest without a recorded added/updated date must not acquire today's date.
    expect(fs.readFileSync(good,'utf8')).not.toContain('updated_at:');
    expect(fs.readFileSync(good,'utf8')).not.toMatch(/^\uFEFF/);
    expect(fs.readFileSync(bad,'utf8')).toBe(malformed('sample-skill'));
    const text=runCli(cli,root,['metadata-sync','--all','--yes'],home);
    expect(text.status).toBe(1);expect(text.stdout+text.stderr).toMatch(diagnostic);
  });
  it('rejects malformed adopt and ingest units',()=>{
    const root=createWorkspaceFixture();roots.push(root);const home=tempDir(),source=tempDir();
    for(const name of ['broken-root','broken-bundle']){
      const dir=path.join(source,name);fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir,'SKILL.md'),name==='broken-root'?malformed(name):`---\nname: ${name}\ndescription: Example.\n---\nExample.\n`);
      if(name==='broken-bundle'){
        const member=path.join(dir,'members','broken-member');fs.mkdirSync(member,{recursive:true});
        fs.writeFileSync(path.join(member,'SKILL.md'),malformed('broken-member'));
      }
    }
    for(const args of [['adopt','--path',source],['ingest-from',source]]){
      const result=runCli(cli,root,[...args,'--json'],home),json=JSON.parse(result.stdout);
      expect(result.status).toBe(1);expect(json.ok).toBe(false);expect(json.plan).toEqual([]);
      expect(json.errors).toHaveLength(2);
      for(const name of ['broken-root','broken-member'])expect(json.errors.some(error=>error.message.includes(`${name}/SKILL.md: invalid SKILL.md frontmatter:`)&&/line \d+, column \d+/.test(error.message))).toBe(true);
      expect(fs.existsSync(path.join(root,'skills','in-progress'))).toBe(false);
    }
    const installed=path.join(home,'.agents/skills/installed-bad');fs.mkdirSync(installed,{recursive:true});
    fs.writeFileSync(path.join(installed,'SKILL.md'),malformed('installed-bad'));
    const installedPreview=runCli(cli,root,['adopt','installed-bad','--json'],home);
    expect(installedPreview.status).toBe(1);expect(JSON.parse(installedPreview.stdout).errors[0].message).toContain('installed-bad/SKILL.md: invalid SKILL.md frontmatter:');
  });
});
