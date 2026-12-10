// AC10 and security S1-S3: pack publish through a fake gh and a local bare remote, offline.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {addDirectory,callCli,workspace,yaml} from '../contracts/fixture.mjs';
import {cli} from '../fixtures/isolated-cli.mjs';
import {TOKEN,fakeGh} from '../fixtures/fake-gh.mjs';

function publisher(){
  const f=workspace(),{log,remotes}=fakeGh(f);
  addDirectory(f);
  f.apply(['activate','sample-skill']);
  f.apply(['provenance','set','sample-skill','--layer','internal','--handle','example-team','--publication','eligible']);
  f.apply(['pack','create','team-tools','--members','sample-skill','--description','Team tools']);
  const calls=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)):[];
  const remoteHead=repo=>spawnSync('git',['--git-dir',path.join(remotes,...repo.split('/')),'rev-parse','main'],{encoding:'utf8'}).stdout.trim();
  return {f,calls,remotes,remoteHead};
}
const publish=(f,extra=[],status=0)=>callCli(f,['pack','publish','team-tools','--repo','example/team-tools',...extra],status);

it('AC10/S2/S3: publishes privately after one reviewed apply, republishes a new commit and refuses stale plans',()=>{
  const {f,calls,remotes,remoteHead}=publisher(),outputs=[];
  const run=(extra,status)=>{const result=publish(f,extra,status);outputs.push(JSON.stringify(result));return result;};
  const preview=run([]);
  expect(preview.data).toMatchObject({visibility:'private',host:'github',mode:'create',url:'https://github.com/example/team-tools',members:[{name:'sample-skill',mode:'copied'}]});
  // S3: --public with the private preview's reference is a plan mismatch; nothing is created.
  expect(run(['--public','--yes','--expect',preview.data.plan_ref],1).errors[0].code).toBe('plan-stale');
  // A changed repository is stale too.
  expect(callCli(f,['pack','publish','team-tools','--repo','example/other','--yes','--expect',preview.data.plan_ref],1).errors[0].code).toBe('plan-stale');
  expect(calls().some(args=>args[1]==='create')).toBe(false);
  const applied=run(['--yes','--expect',preview.data.plan_ref]);
  expect(applied.data).toMatchObject({visibility:'private',commit:expect.stringMatching(/^[a-f0-9]{40}$/)});
  const create=calls().filter(args=>args[1]==='create');
  expect(create).toEqual([['repo','create','example/team-tools','--private','--source',expect.any(String),'--push']]);
  expect(fs.readFileSync(path.join(remotes,'example','team-tools.visibility'),'utf8')).toBe('private');
  expect(remoteHead('example/team-tools')).toBe(applied.data.commit);
  const shown=callCli(f,['pack','show','team-tools']).data.pack;
  expect(shown).toMatchObject({id:expect.stringMatching(/^pack_[a-f0-9]{16}$/),published:{host:'github',repo:'example/team-tools',visibility:'private',commit:applied.data.commit,at:expect.any(String)}});
  expect(callCli(f,['pack','list']).data.packs[0].id).toBe(shown.id);
  // Republish: a changed tree is stale against the old reference, a fresh review pushes a new commit.
  const skill=path.join(f.root,'skills/active/meta/sample-skill/SKILL.md');
  fs.appendFileSync(skill,'\nSecond revision.\n');
  const second=run([]);
  expect(second.data).toMatchObject({mode:'push',changes:{added:[],removed:[],changed:['skillpack.yaml','skills/sample-skill/SKILL.md']}});
  fs.appendFileSync(skill,'Third revision.\n');
  expect(run(['--yes','--expect',second.data.plan_ref],1).errors[0].code).toBe('plan-stale');
  const third=run([]),pushed=run(['--yes','--expect',third.data.plan_ref]);
  expect(pushed.data.commit).not.toBe(applied.data.commit);
  expect(remoteHead('example/team-tools')).toBe(pushed.data.commit);
  expect(calls().filter(args=>args[1]==='create')).toHaveLength(1);
  expect(callCli(f,['pack','show','team-tools']).data.pack).toMatchObject({id:shown.id,published:{commit:pushed.data.commit}});
  // S2: no token in any argument, output or stored file.
  expect(calls().flat().join(' ')).not.toMatch(/token|gho_/i);
  expect(outputs.join('\n')).not.toContain(TOKEN);
  expect(fs.readFileSync(path.join(f.root,'registry/packs.yaml'),'utf8')).not.toContain(TOKEN);
  // A published private repository is never shown or pushed as public.
  expect(run(['--public'],1).errors[0].code).toBe('visibility-mismatch');
  const text=spawnSync(process.execPath,[cli,'pack','publish','team-tools','--repo','example/public-tools','--public'],{cwd:f.base,env:f.env,encoding:'utf8'});
  expect(text.stdout).toContain('Visibility: PUBLIC');
  expect(text.stdout+text.stderr).not.toContain(TOKEN);
});

it.each(['example/x;touch pwned','$(id)/x','example/x y','example/..','example/x`id`','-bad/x|y','example/.hidden','_bad/x'])('S1: refuses repository %j before any process starts',repo=>{
  const {f,calls}=publisher();
  expect(callCli(f,['pack','publish','team-tools','--repo',repo],1).errors[0].code).toBe('invalid-repo');
  expect(calls()).toEqual([]);
  expect(fs.existsSync(path.join(f.base,'pwned'))).toBe(false);
});

it('refuses an unknown host, a missing gh and a signed-out gh with a clear hint',()=>{
  const {f,calls}=publisher();
  expect(publish(f,['--host','gitlab'],1).errors[0]).toMatchObject({code:'host-unsupported',message:expect.stringContaining('Supported hosts: github')});
  f.env.FAKE_GH_AUTH='fail';
  expect(publish(f,[],1).errors[0]).toMatchObject({code:'host-unavailable',hint:expect.stringContaining('gh auth login')});
  // Without the debug seam, Pitbox looks for the real gh on a PATH that has none.
  delete f.env.PITBOX_GH_CLI;
  const key=Object.keys(f.env).find(name=>name.toUpperCase()==='PATH');
  f.env[key]=f.env[key].split(path.delimiter).filter(dir=>!['gh','gh.exe'].some(bin=>fs.existsSync(path.join(dir,bin)))).join(path.delimiter);
  expect(publish(f,[],1).errors[0]).toMatchObject({code:'host-unavailable',message:expect.stringMatching(/not installed/),hint:expect.stringContaining('gh auth login')});
  expect(calls().some(args=>args[1]==='create')).toBe(false);
});

// W7: a PUBLIC publish clears plain Skills for sharing only after the push; a private publish changes no manifest; Skills marked personal still block.
it('W7: marks Pack members shareable only after a public push and blocks only Skills marked personal',()=>{
  const f=workspace(),{remotes}=fakeGh(f);
  addDirectory(f);addDirectory(f,'other-skill');
  for(const name of ['sample-skill','other-skill']){f.apply(['activate',name]);f.apply(['provenance','set',name,'--layer','internal','--handle','example-team']);}
  f.apply(['pack','create','team-tools','--members','sample-skill,other-skill','--description','Team tools']);
  const manifest=name=>path.join(f.root,`skills/active/meta/${name}/skill.yaml`),publication=name=>yaml(f,`skills/active/meta/${name}/skill.yaml`).publication;
  const bytes=()=>['sample-skill','other-skill'].map(name=>fs.readFileSync(manifest(name),'utf8'));
  const before=bytes();
  // Private: no eligibility step, no manifest write.
  const privately=publish(f,['--repo','example/private-tools']);
  expect(privately.plan.some(step=>step.type==='mark-shareable')).toBe(false);
  publish(f,['--repo','example/private-tools','--yes','--expect',privately.data.plan_ref]);
  expect(bytes()).toEqual(before);
  const text=spawnSync(process.execPath,[cli,'pack','publish','team-tools','--repo','example/team-tools','--public'],{cwd:f.base,env:f.env,encoding:'utf8'});
  expect(text.stdout).toContain('Will mark as shareable: other-skill, sample-skill');
  expect(text.stdout.match(/^(?:PLAN|MEMBER|Will mark).*sample-skill/gm)).toHaveLength(2);
  const preview=publish(f,['--public']);
  expect(preview.plan.filter(step=>step.type==='mark-shareable').map(step=>step.target)).toEqual(['other-skill','sample-skill']);
  // An interrupted create (remote made, origin never added) fails without touching a manifest; a fresh preview pushes to it.
  f.env.FAKE_GH_CREATE='partial';
  expect(publish(f,['--public','--yes','--expect',preview.data.plan_ref],1).errors[0].code).toBe('publish-failed');
  expect(bytes()).toEqual(before);
  delete f.env.FAKE_GH_CREATE;
  const retry=publish(f,['--public']);
  expect(retry.data.mode).toBe('push');
  const applied=publish(f,['--public','--yes','--expect',retry.data.plan_ref]);
  expect(spawnSync('git',['--git-dir',path.join(remotes,'example','team-tools'),'rev-parse','main'],{encoding:'utf8'}).stdout.trim()).toBe(applied.data.commit);
  expect(['sample-skill','other-skill'].map(publication)).toEqual(['eligible','eligible']);
  fs.writeFileSync(manifest('other-skill'),fs.readFileSync(manifest('other-skill'),'utf8').replace('personal_context: false','personal_context: true'));
  const blocked=publish(f,['--public'],1);
  expect(blocked.errors).toEqual([expect.objectContaining({code:'publish-blocked',message:expect.stringContaining('other-skill: marked personal (personal_context)')})]);
  expect(JSON.stringify(blocked.errors)).not.toMatch(/private/i);
});

// S: the managed publish folder never writes through a junction planted in the Pitbox cache.
it('refuses to publish through a link in the managed cache folder',()=>{
  const {f,calls}=publisher(),outside=path.join(f.base,'outside');
  fs.mkdirSync(outside);fs.mkdirSync(path.join(f.env.PITBOX_CACHE_DIR,'published','github','example'),{recursive:true});
  fs.symlinkSync(outside,path.join(f.env.PITBOX_CACHE_DIR,'published','github','example','team-tools'),'junction');
  const preview=publish(f);
  expect(preview.warnings).toContainEqual(expect.objectContaining({type:'unsafe-path'}));
  expect(publish(f,['--yes','--expect',preview.data.plan_ref],1).errors[0].code).toBe('unsafe-path');
  expect(fs.readdirSync(outside)).toEqual([]);
  expect(calls().some(args=>args[1]==='create')).toBe(false);
});
