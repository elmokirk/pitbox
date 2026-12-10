// AC11: a Pack of only external Skills publishes as references and installs on the consumer side via pitbox add.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {expect,it} from 'vitest';
import {callCli,workspace,yaml} from '../contracts/fixture.mjs';
import {writeSkill} from '../fixtures/isolated-cli.mjs';
import {fakeGh} from '../fixtures/fake-gh.mjs';

const UPSTREAM='https://github.com/example/upstream';
// Git URL rewrites route GitHub URLs to local fixture repositories; only the file protocol is allowed.
const rewrite=(f,map)=>Object.assign(f.env,{GIT_CONFIG_COUNT:String(map.length),GIT_ALLOW_PROTOCOL:'file',
  ...Object.fromEntries(map.flatMap(([url,dir],i)=>[[`GIT_CONFIG_KEY_${i}`,`url.${pathToFileURL(dir).href}.insteadOf`],[`GIT_CONFIG_VALUE_${i}`,url]]))});

it('AC11: exports a references-only Pack and installs it from its Sources through pitbox add owner/repo',()=>{
  const producer=workspace(),{remotes}=fakeGh(producer),upstream=path.join(producer.base,'upstream');
  for(const name of ['alpha-tool','beta-tool'])writeSkill(path.join(upstream,'skills',name),name);
  const git=(...args)=>expect(spawnSync('git',args,{cwd:upstream,env:producer.env,encoding:'utf8'}).status).toBe(0);
  git('init','-q');git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-qm','Fixture');
  rewrite(producer,[[UPSTREAM,upstream]]);
  producer.apply(['add',UPSTREAM,'--category','meta']);
  // The publish audit stays: imported Skills are private until the owner marks them eligible.
  for(const name of ['alpha-tool','beta-tool']){producer.apply(['activate',name]);producer.apply(['provenance','set',name,'--publication','eligible']);}
  producer.apply(['pack','create','refs-only','--members','alpha-tool,beta-tool']);
  const args=['pack','publish','refs-only','--repo','example/refs-only'],preview=callCli(producer,args);
  expect(preview.data.members).toEqual([
    {name:'alpha-tool',mode:'referenced',reason:`External Skill: installs from its Source ${UPSTREAM}`},
    {name:'beta-tool',mode:'referenced',reason:`External Skill: installs from its Source ${UPSTREAM}`}]);
  expect(callCli(producer,[...args,'--yes','--expect',preview.data.plan_ref]).ok).toBe(true);
  const remote=path.join(remotes,'example','refs-only');
  const files=spawnSync('git',['--git-dir',remote,'ls-tree','-r','--name-only','main'],{encoding:'utf8'}).stdout.trim().split('\n');
  expect(files.some(file=>file.startsWith('skills/'))).toBe(false);
  expect(spawnSync('git',['--git-dir',remote,'show','main:README.md'],{encoding:'utf8'}).stdout).toContain('pitbox add example/refs-only');

  const consumer=workspace();
  rewrite(consumer,[[UPSTREAM,upstream],['https://github.com/example/refs-only',remote]]);
  const added=consumer.apply(['add','example/refs-only','--category','meta']);
  expect(added.ok).toBe(true);
  for(const name of ['alpha-tool','beta-tool']){
    const manifest=yaml(consumer,`skills/inbox/meta/${name}/skill.yaml`);
    expect(manifest.provenance_meta).toMatchObject({origin_url:UPSTREAM,origin_ref:expect.stringMatching(/^[a-f0-9]{40}$/)});
    expect(fs.readFileSync(path.join(consumer.root,`skills/inbox/meta/${name}/SKILL.md`),'utf8')).toContain('Safe fixture instructions.');
  }
});
