// Release authority, exact artifact handoff and supported consumer matrix.
import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {releaseContext,writeReleaseMetadata,verifyReleaseArtifact} from '../scripts/lib/release-artifact.mjs';
import YAML from 'yaml';

const repo=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(repo,file),'utf8');
const digest=(algorithm,data,encoding='hex')=>createHash(algorithm).update(data).digest(encoding);
const env={GITHUB_REPOSITORY:'elmokirk/pitbox',GITHUB_SHA:'a'.repeat(40),GITHUB_REF:'refs/tags/v0.1.0',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',PITBOX_BOOTSTRAP:'false'};

describe('release refusal and artifact binding',()=>{
  it.each([
    ['push','0.1.0','false','prepare'],['workflow_dispatch','0.1.0','true','bootstrap'],
    ['workflow_dispatch','0.1.0','false','prepare'],['push','0.2.0','false','oidc'],
    ['workflow_dispatch','0.2.0','false','oidc']
  ])('%s %s bootstrap=%s selects %s',(event,version,bootstrap,mode)=>{
    expect(releaseContext({...env,GITHUB_EVENT_NAME:event,GITHUB_REF:`refs/tags/v${version}`,PITBOX_BOOTSTRAP:bootstrap},version).mode).toBe(mode);
  });
  it.each([
    {GITHUB_REF:'refs/heads/main'},{GITHUB_REF:'refs/tags/v0.2.0'},
    {GITHUB_REF:''},{GITHUB_SHA:''},{GITHUB_SHA:'bad'},
    {GITHUB_REPOSITORY:'example/private-source'},{GITHUB_RUN_ID:''},{GITHUB_RUN_ATTEMPT:'0'},
    {PITBOX_BOOTSTRAP:'yes'},{GITHUB_EVENT_NAME:'pull_request'},
    {PITBOX_BOOTSTRAP:'true'}
  ])('refuses invalid release context: %j',patch=>{
    expect(()=>releaseContext({...env,...patch},'0.1.0')).toThrow();
  });
  it('refuses bootstrap for later versions even on a matching dispatch',()=>{
    expect(()=>releaseContext({...env,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/tags/v0.2.0',PITBOX_BOOTSTRAP:'true'},'0.2.0')).toThrow();
  });

  function fixture(run,version='0.1.0'){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-release-'));
    try{
      const context=releaseContext({...env,GITHUB_REF:`refs/tags/v${version}`},version),bytes=Buffer.from('exact test archive bytes');
      const packed={id:`@pitbox/cli@${version}`,name:'@pitbox/cli',version,filename:`pitbox-cli-${version}.tgz`,size:bytes.length,unpackedSize:100,integrity:`sha512-${digest('sha512',bytes,'base64')}`,shasum:digest('sha1',bytes),files:[{path:'package.json',size:100}]};
      fs.writeFileSync(path.join(dir,packed.filename),bytes);
      fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify([packed]));
      const metadataSha256=writeReleaseMetadata(dir,context);
      const artifact={id:456,name:context.artifact_name,expired:false,workflow_run:{id:123,head_sha:env.GITHUB_SHA}};
      run({dir,context,packed,expected:{id:'456',metadataSha256},artifact});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  }
  it('round trips only the exact checked bundle; accepts both supported npm manifest shapes',()=>fixture(({dir,context,packed,expected,artifact})=>{
    expect(verifyReleaseArtifact(dir,context,expected,artifact)).toBe(path.join(dir,packed.filename));
    expect(fs.readdirSync(dir).sort()).toEqual(['SHA256SUMS','manifest.json','origin.json',packed.filename].sort());
    const origin=JSON.parse(fs.readFileSync(path.join(dir,'origin.json'),'utf8'));
    expect(origin.origin_url).toBe('https://github.com/elmokirk/pitbox');
    expect(origin.origin_ref).toBe(env.GITHUB_SHA);
    fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({'@pitbox/cli':packed}));
    expected.metadataSha256=writeReleaseMetadata(dir,context);
    expect(verifyReleaseArtifact(dir,context,expected,artifact)).toBe(path.join(dir,packed.filename));
  }));
  // The workflow reads the version from package.json, so this run follows the version being released.
  const version=JSON.parse(read('package.json')).version;
  it('runs the workflow Node programs through pack selection, sealing and upload verification',()=>fixture(({dir,context,packed,artifact})=>{
    const workflow=YAML.parse(read('.github/workflows/release.yml'));
    const temp=path.dirname(dir),envFile=path.join(dir,'github-env'),output=path.join(dir,'github-output'),summary=path.join(dir,'github-summary');
    // The workflow programs select a fixed runner-temp subdirectory.
    const runner=fs.mkdtempSync(path.join(temp,'pitbox-runner-'));
    try{
      fs.renameSync(dir,path.join(runner,'pitbox-release'));
      const bundle=path.join(runner,'pitbox-release');
      const files={GITHUB_ENV:envFile.replace(dir,runner),GITHUB_OUTPUT:output.replace(dir,runner),GITHUB_STEP_SUMMARY:summary.replace(dir,runner)};
      const runStep=(job,name,patch={})=>{
        const step=workflow.jobs[job].steps.find(s=>s.name===name);
        const source=step.run.match(/node --input-type=module <<'NODE'\n([\s\S]*?)\nNODE/)[1];
        return spawnSync(process.execPath,['--input-type=module','-e',source],{cwd:repo,
          env:{...process.env,...env,GITHUB_REF:context.tag,...files,RUNNER_TEMP:runner,...patch},encoding:'utf8'});
      };
      expect(runStep('verify-release','Verify release tag').status).toBe(0);
      expect(fs.readFileSync(files.GITHUB_OUTPUT,'utf8')).toContain(`mode=${context.mode}\n`);
      expect(runStep('prepare','Pack release artifact').status).toBe(0);
      expect(fs.readFileSync(files.GITHUB_ENV,'utf8')).toContain(`PITBOX_RELEASE_TARBALL=${path.join(bundle,packed.filename)}\n`);
      expect(runStep('prepare','Record checked artifact identity').status).toBe(0);
      const metadataSha256=fs.readFileSync(files.GITHUB_OUTPUT,'utf8').match(/metadata_sha256=([0-9a-f]{64})/)[1];
      fs.writeFileSync(path.join(runner,'artifact-api.json'),JSON.stringify(artifact));
      const options={PITBOX_ARTIFACT_ID:'456',PITBOX_METADATA_SHA256:metadataSha256};
      expect(runStep('upload','Verify prepared artifact',options).status).toBe(0);
      expect(runStep('upload','Verify prepared artifact',{...options,PITBOX_METADATA_SHA256:''}).status).toBe(1);
      fs.writeFileSync(path.join(bundle,packed.filename),'changed');
      expect(runStep('upload','Verify prepared artifact',options).status).toBe(1);
      expect(context.origin_ref).toBe(env.GITHUB_SHA);
    }finally{
      // Restore the directory for fixture's own cleanup.
      fs.renameSync(path.join(runner,'pitbox-release'),dir);
      fs.rmSync(runner,{recursive:true,force:true});
    }
  },version));
  it('refuses extra preparation files before any artifact can be persisted',()=>fixture(({dir,context})=>{
    fs.writeFileSync(path.join(dir,'unapproved.txt'),'unapproved');
    expect(()=>writeReleaseMetadata(dir,context)).toThrow('unexpected preparation files');
  }));
  it.each(['tarball','manifest','origin','sums','missing','extra','directory','wrong-id','missing-id','missing-digest','wrong-digest','wrong-run','wrong-sha','wrong-name','expired','missing-run','wrong-attempt','wrong-version','private-origin'])(
    'hard refuses %s before returning a publish path',kind=>fixture(({dir,context,packed,expected,artifact})=>{
      const edit=(file,value)=>fs.writeFileSync(path.join(dir,file),value);
      if(kind==='tarball')edit(packed.filename,'tampered');
      if(kind==='manifest')edit('manifest.json','[]');
      if(kind==='origin')edit('origin.json','{');
      if(kind==='sums')edit('SHA256SUMS','');
      if(kind==='missing')fs.unlinkSync(path.join(dir,'manifest.json'));
      if(kind==='extra')edit('unapproved.txt','extra');
      if(kind==='directory'){fs.unlinkSync(path.join(dir,'origin.json'));fs.mkdirSync(path.join(dir,'origin.json'));}
      if(kind==='wrong-id')artifact.id=789;
      if(kind==='missing-id')expected.id='';
      if(kind==='missing-digest')expected.metadataSha256='';
      if(kind==='wrong-digest')expected.metadataSha256='b'.repeat(64);
      if(kind==='wrong-run')artifact.workflow_run.id=789;
      if(kind==='wrong-sha')artifact.workflow_run.head_sha='b'.repeat(40);
      if(kind==='wrong-name')artifact.name='other';
      if(kind==='expired')artifact.expired=true;
      if(kind==='missing-run')delete artifact.workflow_run;
      if(kind==='wrong-attempt')context={...context,run_attempt:'2'};
      if(kind==='wrong-version')context=releaseContext({...env,GITHUB_REF:'refs/tags/v0.2.0'},'0.2.0');
      if(kind==='private-origin'){
        const origin=JSON.parse(fs.readFileSync(path.join(dir,'origin.json'),'utf8'));
        origin.origin_url='https://github.com/example/private';
        const json=JSON.stringify(origin);edit('origin.json',json);
        expected.metadataSha256=digest('sha256',json);
      }
      expect(()=>verifyReleaseArtifact(dir,context,expected,artifact)).toThrow();
    })
  );
  it.each(['malformed','empty','foreign','multiple','traversal','absolute','wrong-version','missing-version','integrity','size','shasum'])(
    'refuses pack manifest %s without writing approval metadata',kind=>fixture(({dir,context,packed})=>{
      fs.unlinkSync(path.join(dir,'origin.json'));fs.unlinkSync(path.join(dir,'SHA256SUMS'));
      let data=[packed];
      if(kind==='empty')data=[];
      if(kind==='foreign')data={other:packed};
      if(kind==='multiple')data=[packed,packed];
      if(kind==='traversal')packed.filename='../outside.tgz';
      if(kind==='absolute')packed.filename='C:\\outside.tgz';
      if(kind==='wrong-version')packed.version='0.2.0';
      if(kind==='missing-version')delete packed.version;
      if(kind==='integrity')packed.integrity='sha512-bad';
      if(kind==='size')packed.size++;
      if(kind==='shasum')packed.shasum='bad';
      fs.writeFileSync(path.join(dir,'manifest.json'),kind==='malformed'?'{':JSON.stringify(data));
      expect(()=>writeReleaseMetadata(dir,context)).toThrow();
      expect(fs.existsSync(path.join(dir,'origin.json'))).toBe(false);
    })
  );
});

it('prepares before protected upload and exposes the bootstrap token only in its upload step',()=>{
  const workflow=YAML.parse(read('.github/workflows/release.yml'));
  const {prepare,upload}=workflow.jobs;
  expect(workflow.on.workflow_dispatch.inputs.bootstrap).toMatchObject({type:'boolean',default:false});
  expect(prepare.environment).toBe('release-preparation');
  expect(upload.environment).toBe('npm-release');
  expect(upload.if).toContain("needs.verify-release.outputs.mode != 'prepare'");
  const pack=prepare.steps.findIndex(s=>s.name==='Pack release artifact');
  const gate=prepare.steps.findIndex(s=>s.name==='Test release artifact');
  const persist=prepare.steps.findIndex(s=>s.uses?.startsWith('actions/upload-artifact@'));
  expect(pack).toBeGreaterThan(-1);expect(gate).toBeGreaterThan(pack);expect(persist).toBeGreaterThan(gate);
  expect(prepare.steps[pack].env.PITBOX_RELEASE).toBe('1');
  expect(prepare.steps[gate].run).toBe('npm run test:gate');
  expect(prepare.steps.filter(s=>s.run?.includes('npm pack --json'))).toHaveLength(1);
  // Prepack owns the single UI build; the source checks must not build it a second time.
  expect(prepare.steps.find(s=>s.name==='UI checks').run).not.toContain('npm run build');
  expect(prepare.steps[persist].with.path).toBe('${{ runner.temp }}/pitbox-release/');
  expect(prepare.steps[persist].with['if-no-files-found']).toBe('error');
  expect(prepare.steps[persist].uses).toBe('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9');
  expect(prepare.steps[persist].with.archive).toBe(true);
  expect(upload.steps.find(s=>s.uses?.startsWith('actions/download-artifact@')).uses).toBe('actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333');
  expect(upload.steps.find(s=>s.uses?.startsWith('actions/download-artifact@')).with['digest-mismatch']).toBe('error');
  expect(upload.steps.find(s=>s.uses?.startsWith('actions/download-artifact@')).with['artifact-ids']).toBe('${{ needs.prepare.outputs.artifact_id }}');
  const verify=upload.steps.findIndex(s=>s.name==='Verify prepared artifact');
  expect(upload.steps[verify].run).toContain('verifyReleaseArtifact');
  expect(upload.steps[verify].run).toContain('gh api');
  expect(upload.steps[verify].env.PITBOX_METADATA_SHA256).toBe('${{ needs.prepare.outputs.metadata_sha256 }}');
  for(const job of [prepare,upload]){
    expect(job.steps.find(s=>s.name==='Pin npm').run).toBe('npm install -g npm@11.12.1');
    for(const step of job.steps)expect(step.with?.cache).toBeUndefined();
  }
  expect(upload.steps.map(s=>s.run||'').join('\n')).not.toMatch(/npm (pack|ci|test|run)|prepack/);
  const publishes=upload.steps.filter(s=>s.name?.startsWith('Publish'));
  expect(publishes).toHaveLength(2);
  for(const step of publishes){
    expect(upload.steps.indexOf(step)).toBeGreaterThan(verify);
    expect(step.env.NPM_CONFIG_FETCH_RETRIES).toBe('0');
    expect(step.run).toContain('npm publish "$PITBOX_RELEASE_TARBALL" --ignore-scripts --access public --provenance');
  }
  const bootstrap=publishes.find(s=>s.env?.NODE_AUTH_TOKEN);
  expect(bootstrap.if).toBe("needs.verify-release.outputs.mode == 'bootstrap'");
  expect(bootstrap.env.NODE_AUTH_TOKEN).toBe('${{ secrets.NPM_BOOTSTRAP_TOKEN }}');
  expect(bootstrap.run).toContain('test -n "$NODE_AUTH_TOKEN"');
  expect(publishes.find(s=>s!==bootstrap).if).toBe("needs.verify-release.outputs.mode == 'oidc'");
  expect(publishes.find(s=>s!==bootstrap).run).toContain('unset NODE_AUTH_TOKEN NPM_TOKEN NPM_BOOTSTRAP_TOKEN');
  expect(publishes.find(s=>s!==bootstrap).run).toContain("export NODE_AUTH_TOKEN=''");
  expect(publishes.find(s=>s!==bootstrap).run).toContain('test -n "$ACTIONS_ID_TOKEN_REQUEST_URL"');
  expect(publishes.find(s=>s!==bootstrap).run).toContain('test -n "$ACTIONS_ID_TOKEN_REQUEST_TOKEN"');
  expect(upload.steps.find(s=>s.uses?.startsWith('actions/setup-node@')).with['registry-url']).toBe('https://registry.npmjs.org');
  const secretSteps=Object.values(workflow.jobs).flatMap(job=>job.steps||[]).filter(s=>JSON.stringify(s).includes('secrets.NPM_BOOTSTRAP_TOKEN'));
  expect(secretSteps).toEqual([bootstrap]);
  const terms=prepare.steps.find(s=>s.name==='Provide owner deny terms');
  expect(terms.env.PITBOX_DENY_TERMS).toBe('${{ secrets.PITBOX_DENY_TERMS }}');
  expect(terms.run).toContain('::add-mask::%s');
  expect(read('.github/workflows/release.yml')).not.toContain('vars.PITBOX_DENY_TERMS');
  expect(read('tests/publish-gate.gate.mjs')).toContain('process.env.PITBOX_RELEASE_TARBALL');
  for(const phrase of ['required reviewer','NPM_BOOTSTRAP_TOKEN','PITBOX_DENY_TERMS','trusted publisher','release-preparation'])expect(read('docs/site/how-to/release-to-npm.md')).toContain(phrase);
});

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
    expect(pkg.homepage).toBe('https://www.pitbox.space');
    expect(pkg.bugs).toEqual({url:'https://github.com/elmokirk/pitbox/issues'});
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
  expect(release.jobs.prepare.needs).toEqual(['verify-release','ci']);
  expect(release.jobs.upload.needs).toEqual(['verify-release','prepare']);
  for(const name of ['test','tarball']){
    expect(ci.jobs[name].strategy.matrix).toEqual({os:['ubuntu-latest','windows-latest','macos-latest'],node:[22,24]});
    expect(ci.jobs[name].if).toBe("github.event_name != 'schedule'");
  }
  expect(release.permissions).toEqual({contents:'read'});
  expect(release.jobs.upload.permissions).toEqual({contents:'read',actions:'read','id-token':'write'});
});

it('aligns every shipped plugin attribution with the license holder',()=>{
  const holder=['Ki','rk Klei','nau'].join('');
  for(const file of ['plugins/claude-code/.claude-plugin/plugin.json','plugins/codex/.codex-plugin/plugin.json']){
    expect(JSON.parse(read(file)).author.name).toBe(holder);
  }
  expect(JSON.parse(read('.claude-plugin/marketplace.json')).owner.name).toBe(holder);
});
