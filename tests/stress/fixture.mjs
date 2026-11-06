import fs from 'node:fs';
import path from 'node:path';
import {isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';
import {createWorkspaceFixture} from '../fixtures/workspace.mjs';

export function stressFixture({count=0,installed=false,foreign=0,workspaceParent}={}){
  const f=isolatedCli({workspaceParent});
  const seed=createWorkspaceFixture();
  try{
    fs.mkdirSync(f.root,{recursive:true});
    fs.cpSync(path.join(seed,'registry'),path.join(f.root,'registry'),{recursive:true});
    const template=fs.readFileSync(path.join(seed,'skills/active/meta/sample-skill/skill.yaml'),'utf8');
    const skillText=fs.readFileSync(path.join(seed,'skills/active/meta/sample-skill/SKILL.md'),'utf8');
    fs.writeFileSync(path.join(f.root,'registry','harnesses.yaml'),'harnesses:\n'+['claude-code','codex','opencode','cursor','github-copilot','pi'].map(id=>`  ${id}: {enabled: true}\n`).join(''));
    // Model the child's isolated folders independently of ambient caller overrides.
    const targets=[
      ['claude-code',path.join(f.env.CLAUDE_CONFIG_DIR,'skills')],
      ['agents',path.join(f.home,'.agents','skills')],
      ['pi',path.join(f.home,'.pi','agent','skills')],
      ['opencode',path.join(f.env.XDG_CONFIG_HOME,'opencode','skills')],
      ['cursor',path.join(f.home,'.cursor','skills')],
      ['github-copilot',path.join(f.home,'.copilot','skills')]
    ].map(([id,destination])=>({id,destination}));
    for(const target of targets)fs.mkdirSync(target.destination,{recursive:true});
    f.targets=targets;
    for(let i=0;i<count;i++){
      const name=`generated-${String(i).padStart(4,'0')}`,dir=path.join(f.root,'skills','active','meta',name);
      fs.mkdirSync(dir,{recursive:true});
      const text=skillText.replaceAll('sample-skill',name);
      fs.writeFileSync(path.join(dir,'SKILL.md'),i%2===0?text.replaceAll('\n','\r\n'):text);
      fs.writeFileSync(path.join(dir,'skill.yaml'),template.replaceAll('sample-skill',name).replace('targets: [codex, opencode]','targets: [claude-code, codex, opencode, cursor, github-copilot, pi]'));
      if(i%25===0){
        // Distinct NFC and NFD filenames (not Skill IDs, whose contract is ASCII kebab-case).
        for(const file of ['café.txt','cafe\u0301-notes.txt'])fs.writeFileSync(path.join(dir,file),'Unicode fixture\r\n');
        fs.mkdirSync(path.join(dir,'references'));
        fs.writeFileSync(path.join(dir,'references','guide.md'),'# Bundled reference\nSafe instructions.\n');
      }
      if(i===0)fs.writeFileSync(path.join(dir,'near-limit.txt'),'x'.repeat(1024*1024-16));
      if(installed)for(const target of targets)fs.cpSync(dir,path.join(target.destination,name),{recursive:true});
    }
    for(let i=0;i<foreign;i++)writeSkill(path.join(targets[0].destination,`foreign-${i}`),`foreign-${i}`);
    fs.mkdirSync(path.join(targets[0].destination,'invalid-folder'),{recursive:true});
    fs.writeFileSync(path.join(targets[0].destination,'invalid-folder','README.md'),'Not a Skill');
    return f;
  }catch(error){f.cleanup();throw error;}
  finally{fs.rmSync(seed,{recursive:true,force:true});}
}
