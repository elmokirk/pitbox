// npm publication wiring. package.json must declare a public package with
// provenance, the release workflow must publish through npm trusted publishing (OIDC,
// no long-lived token), and CI must prove the packed tarball installs for a stranger
// on every supported OS and Node version.
import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';

const repo=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(repo,file),'utf8');

describe('npm release configuration',()=>{
  it('uses the exact agreed copyright holder',()=>{
    expect(read('LICENSE').split(/\r?\n/)[2]).toBe('Copyright (c) 2026 '+['Ki','rk Klei','nau'].join(''));
  });
  it('package.json publishes a public package with provenance and repository links',()=>{
    const pkg=JSON.parse(read('package.json'));
    expect(pkg.private).toBe(false);
    expect(pkg.description).toBeTruthy();
    expect(read('README.md')).toContain(pkg.description);
    expect(pkg.license).toBe('MIT');
    expect(pkg.author).toBe(['Ki','rk Klei','nau'].join('')+' (https://github.com/elmokirk)');
    expect(pkg.keywords).toEqual(['agent-skills','claude-code','codex','cursor','mcp','skills','pi-package']);
    expect(pkg.publishConfig).toEqual({access:'public',provenance:true});
    expect(pkg.repository).toEqual({type:'git',url:'git+https://github.com/elmokirk/pitbox.git'});
    expect(pkg.homepage).toBe('https://github.com/elmokirk/pitbox#readme');
    expect(pkg.bugs).toEqual({url:'https://github.com/elmokirk/pitbox/issues'});
  });

  it('release.yml publishes a pushed v* tag through npm trusted publishing',()=>{
    const release=read('.github/workflows/release.yml');
    expect(release).toMatch(/tags:\s*\r?\n\s*-\s*'v\*'/);
    expect(release).toContain('workflow_dispatch:');
    expect(release).toContain('id-token: write');
    expect(release).toContain('node-version: 24');
    expect(release).toContain('npm install -g npm@11.12.1');
    expect(release).toContain('npm publish "$PITBOX_RELEASE_TARBALL" --ignore-scripts');
    expect(release).not.toContain('NPM_TOKEN');
    expect(release).not.toContain('vars.PITBOX_DENY_TERMS');
    for(const [,,ref] of release.matchAll(/uses: (\S+)@(\S+)/g))expect(ref,'unpinned third-party action').toMatch(/^[0-9a-f]{40}$/);
  });

  it('blocks branch dispatches and mismatched tags before the publish job',()=>{
    const jobs=YAML.parse(read('.github/workflows/release.yml')).jobs;
    expect(jobs.release.needs).toEqual(['verify-release','ci']);
    expect(jobs.release.if).toContain("startsWith(github.ref, 'refs/tags/v')");
    const step=jobs['verify-release'].steps.find(step=>step.name==='Verify release tag');
    const script=step.run.match(/node <<'NODE'\n([\s\S]*?)\nNODE/)[1];
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-release-tag-'));
    try{
      fs.writeFileSync(path.join(temp,'package.json'),JSON.stringify({version:'0.1.0'}));
      for(const [ref,status] of [['refs/heads/main',1],['refs/tags/v0.2.0',1],['refs/tags/v',1],['refs/tags/v0.1.0',0]]){
        const run=spawnSync(process.execPath,['-e',script],{cwd:temp,env:{...process.env,GITHUB_REF:ref},encoding:'utf8'});
        expect(run.status,`${ref}: ${run.stderr}`).toBe(status);
      }
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
  });

  it('checks and publishes the same hashed artifact without a second prepack build',()=>{
    const steps=YAML.parse(read('.github/workflows/release.yml')).jobs.release.steps;
    const pack=steps.findIndex(step=>step.name==='Pack release artifact');
    const gate=steps.findIndex(step=>step.name==='Test release artifact');
    const publish=steps.findIndex(step=>step.name==='Publish to npm');
    expect(pack).toBeGreaterThan(-1);
    expect(gate).toBeGreaterThan(pack);
    expect(publish).toBeGreaterThan(gate);
    expect(steps[pack].env.PITBOX_RELEASE).toBe('1');
    expect(steps[pack].run).toContain('sha256sum');
    expect(steps[gate].run).toContain('npm run test:gate');
    expect(steps[publish].run).toContain('sha256sum --check');
    expect(steps[publish].run).toContain('npm publish "$PITBOX_RELEASE_TARBALL" --ignore-scripts');
    expect(read('tests/publish-gate.gate.mjs')).toContain('process.env.PITBOX_RELEASE_TARBALL');
  });

  it.each(['array','name-keyed map','empty','foreign','multiple','unsafe filename'])('checks npm pack release output: %s',format=>{
    const steps=YAML.parse(read('.github/workflows/release.yml')).jobs.release.steps;
    const step=steps.find(step=>step.name==='Pack release artifact');
    const script=step.run.match(/node(?: --input-type=module)? <<'NODE'\n([\s\S]*?)\nNODE/)[1];
    const packed={name:'pitbox',filename:'pitbox-0.1.0.tgz',size:100,unpackedSize:200,files:[{path:'package.json',size:50}]};
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-release-manifest-'));
    try{
      const dir=path.join(temp,'pitbox-release'),envFile=path.join(temp,'github-env');
      fs.mkdirSync(dir);
      const outputs={array:[packed],'name-keyed map':{pitbox:packed},empty:[],foreign:{other:packed},multiple:{pitbox:packed,other:packed},'unsafe filename':{pitbox:{...packed,filename:'../outside.tgz'}}};
      fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(outputs[format]));
      const inputType=step.run.includes('node --input-type=module')?'module':'commonjs';
      const result=spawnSync(process.execPath,[`--input-type=${inputType}`,'-e',script],{cwd:repo,env:{...process.env,RUNNER_TEMP:temp,GITHUB_ENV:envFile},encoding:'utf8'});
      if(!['array','name-keyed map'].includes(format)){
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Invalid npm pack manifest');
        expect(fs.existsSync(envFile)).toBe(false);
        return;
      }
      expect(result.status,result.stderr).toBe(0);
      expect(fs.readFileSync(envFile,'utf8')).toBe(`PITBOX_RELEASE_TARBALL=${path.join(dir,packed.filename)}\nPITBOX_RELEASE_MANIFEST=${path.join(dir,'manifest.json')}\n`);
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
  });

  it('takes private deny terms only from a masked secret',()=>{
    const release=YAML.parse(read('.github/workflows/release.yml')).jobs.release;
    const terms=release.steps.find(step=>step.name==='Provide owner deny terms');
    expect(terms.env.PITBOX_DENY_TERMS).toBe('${{ secrets.PITBOX_DENY_TERMS }}');
    expect(read('.github/workflows/release.yml')).toContain('GitHub masks the secret');
    expect(terms.run).toContain('::add-mask::%s');
  });

  it('pins the publishing npm version exactly and avoids release dependency caches',()=>{
    const steps=YAML.parse(read('.github/workflows/release.yml')).jobs.release.steps;
    expect(steps.find(step=>step.name==='Upgrade npm for trusted publishing').run).toBe('npm install -g npm@11.12.1');
    for(const step of steps)expect(step.with?.cache).toBeUndefined();
    expect(steps.some(step=>step.uses?.startsWith('actions/cache@'))).toBe(false);
  });

  it('binds publishing to the documented npm-release environment',()=>{
    const release=YAML.parse(read('.github/workflows/release.yml')).jobs.release;
    expect(release.environment).toBe('npm-release');
    const docs=read('docs/site/how-to/release-to-npm.md');
    for(const phrase of ['release.yml','npm-release','required reviewer','PITBOX_DENY_TERMS','trusted publisher'])expect(docs).toContain(phrase);
  });

  it('CI installs the packed tarball as a stranger on every supported OS and Node',()=>{
    const ci=read('.github/workflows/ci.yml');
    const start=ci.indexOf('  tarball:');
    expect(start).toBeGreaterThan(-1);
    const job=ci.slice(start);
    expect(job).toContain('os: [ubuntu-latest, windows-latest, macos-latest]');
    expect(job).toContain('node: [22, 24]');
    expect(job).toMatch(/- run: npm pack\r?$/m);
    expect(job).toContain('export HOME=');
    expect(job).toContain('USERPROFILE=');
    // Bare `npx <file.tgz>` exits 0 without running the bin on Windows with npm 11; the job names the bin.
    expect(job).toMatch(/npm exec --yes --package "\$tarball" -- pitbox --help/);
    expect(job).toMatch(/npm exec --yes --package "\$tarball" -- pitbox init/);
    expect(job).toMatch(/npm exec --yes --package "\$tarball" -- pitbox doctor/);
    expect(job).not.toMatch(/npx --yes "\$tarball"/);
    expect(job).toContain('set -eo pipefail');
  });
});

it('pins every CI action, discards checkout credentials and serializes workflow runs',()=>{
  for(const file of ['ci','release']){
    const workflow=YAML.parse(read(`.github/workflows/${file}.yml`));
    expect(workflow.concurrency).toEqual({group:file==='ci'?'ci-${{ github.workflow }}-${{ github.ref }}':'release','cancel-in-progress':file==='ci'});
    for(const job of Object.values(workflow.jobs))for(const step of job.steps||[]){
      if(step.uses)expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
      if(step.uses?.startsWith('actions/checkout@'))expect(step.with?.['persist-credentials']).toBe(false);
    }
  }
});

it('requires the same-commit full CI matrix before publication',()=>{
  const ci=YAML.parse(read('.github/workflows/ci.yml'));
  const release=YAML.parse(read('.github/workflows/release.yml'));
  expect(ci.on).toHaveProperty('workflow_call');
  expect(release.jobs.ci).toEqual({needs:'verify-release',uses:'./.github/workflows/ci.yml'});
  expect(release.jobs.release.needs).toContain('ci');
  for(const name of ['test','tarball']){
    expect(ci.jobs[name].strategy.matrix).toEqual({os:['ubuntu-latest','windows-latest','macos-latest'],node:[22,24]});
    expect(ci.jobs[name].if).toBe("github.event_name != 'schedule'");
  }
  expect(release.permissions).toEqual({contents:'read'});
  expect(release.jobs.release.permissions).toEqual({contents:'read','id-token':'write'});
});

it('aligns every shipped plugin attribution with the license holder',()=>{
  const holder=['Ki','rk Klei','nau'].join('');
  for(const file of ['plugins/claude-code/.claude-plugin/plugin.json','plugins/codex/.codex-plugin/plugin.json']){
    expect(JSON.parse(read(file)).author.name).toBe(holder);
  }
  expect(JSON.parse(read('.claude-plugin/marketplace.json')).owner.name).toBe(holder);
});
