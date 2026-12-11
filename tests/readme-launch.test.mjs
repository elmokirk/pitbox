// README contracts follow the user flow, rather than fixed line offsets or old comparison tables.
import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const repo=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(repo,file),'utf8');
const section=(text,heading)=>text.split(`## ${heading}\n`)[1]?.split('\n## ')[0];

it('opens with a centered product panel and links the current hero film',()=>{
  const text=read('README.md'),intro=text.split('## Why Pitbox')[0];
  expect(text).toMatch(/<h1 align="center">Pitbox<\/h1>/);
  expect(text).toContain('<strong>All your Skills. One home. Every agent.</strong>');
  const definition=text.split('</strong></p>\n')[1].split('<p align="center">')[0].trim();
  // Check the opening's meaning and placement without prescribing sentence count or wording.
  expect(definition).toMatch(/(?:you own|your own|user-owned)/i);
  expect(definition).toMatch(/across (?:coding )?agents/i);
  expect(definition).toMatch(/Git-backed.*reviewed Skills/i);
  expect(definition).toMatch(/(?:compare|track).*installed copies/i);
  expect(definition).toMatch(/cannot prove.*safe.*useful/i);
  const overview=section(text,'What is Pitbox?');
  for(const term of ['command-line tool','browser app','MCP','Model Context Protocol','`pitbox harness`'])expect(overview).toContain(term);
  expect(overview).not.toMatch(/workspace|two or more coding agents/);
  expect(text.indexOf('two or more coding agents')).toBeLessThan(text.indexOf('img.shields.io'));
  expect(intro).toContain('A Skill is a folder');
  expect(intro).toContain('A workspace is your');
  expect(intro).toContain('two or more coding agents');
  expect(section(text,'Why Pitbox')).toContain('One agent');
  expect(text).toContain('Every Skill is scanned on ingest, adopt and update, and before sync.');
  expect(text).toContain('src="docs/assets/pitbox-hero-poster.png" width="462" height="260"');
  expect(text).toContain('href="docs/assets/pitbox-hero.mp4"');
  expect(text).toContain('<strong>Watch the launch film</strong>');
  expect(text).not.toContain('Watch the walkthrough');
  for(const file of ['docs/assets/pitbox-mark.svg','docs/assets/pitbox-hero-poster.png','docs/assets/pitbox-hero.mp4','docs/site/assets/local-ui-skills.png'])expect(fs.existsSync(path.join(repo,file)),file).toBe(true);
  expect(fs.existsSync(path.join(repo,'docs/assets/pitbox-hero.gif'))).toBe(false);
  expect(fs.statSync(path.join(repo,'docs/assets/pitbox-hero.mp4')).size).toBeLessThanOrEqual(9_500_000);
  const poster=fs.readFileSync(path.join(repo,'docs/assets/pitbox-hero-poster.png'));
  expect(poster.subarray(1,4).toString()).toBe('PNG');
  expect(poster.readUInt32BE(16)).toBeLessThanOrEqual(1600);
  expect(text).toContain('user-attachments URL on its own line');
});

it('ships the documented full-length v6 delivery and matching poster with verifiable identities',()=>{
  const manifest=JSON.parse(read('docs/assets/pitbox-hero.json'));
  expect(manifest.source).toMatchObject({
    file:'pitbox-launch-v6-16x9.mp4',
    sha256:'004d6ee1839758d661b1619ca97b362dc0dbda434fda8472b814d68abeb16d88',
    bytes:15_100_954,width:1920,height:1080,frames:2721,frameRate:'30/1',durationSeconds:90.7,audio:false
  });
  const {source,delivery,poster}=manifest;
  expect(delivery.file).toBe('pitbox-hero.mp4');
  expect(poster.file).toBe('pitbox-hero-poster.png');
  for(const asset of [delivery,poster]){
    const bytes=fs.readFileSync(path.join(repo,'docs/assets',asset.file));
    expect(bytes.length).toBe(asset.bytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(asset.sha256);
  }
  expect(delivery.bytes).toBeLessThan(10_000_000);
  for(const key of ['frames','frameRate','durationSeconds','audio'])expect(delivery[key],key).toBe(source[key]);
  expect(delivery.width*source.height).toBe(delivery.height*source.width);
  expect(poster.width).toBe(delivery.width);expect(poster.height).toBe(delivery.height);
  expect(poster.frameIndex).toBeGreaterThanOrEqual(0);expect(poster.frameIndex).toBeLessThan(delivery.frames);
  const png=fs.readFileSync(path.join(repo,'docs/assets',poster.file));
  expect(png.readUInt32BE(16)).toBe(poster.width);expect(png.readUInt32BE(20)).toBe(poster.height);
  expect(read('docs/assets/README.md')).toContain('pitbox-hero.json');
  expect(read('docs/site/how-to/release-to-npm.md')).toContain('(../../assets/README.md)');
  expect(read('docs/site/how-to/release-to-npm.md')).not.toContain('pitbox-hero.gif');
});

it('keeps the installer comparison factual and moves depth to the guide',()=>{
  const text=read('README.md'),comparison=section(text,'Why Pitbox');
  expect(comparison).toContain('installs into multiple agents and can list, check, update and remove');
  expect(comparison).toContain('reviewed Git source');
  expect(comparison).toContain('drift comparisons');
  expect(comparison).toContain('(docs/site/guide/why-pitbox.md)');
  expect(text).toContain('Switch a Skill off without deleting its source');
  // Removing the stale vendor table also removes date-sensitive, untested comparisons.
  expect(text).not.toContain('Alternatives (checked');
});

it('ships optional demo recording sources while the current film leads the README',()=>{
  const tape=read('docs/assets/demo.tape'),seed=read('docs/assets/demo-seed.sh');
  expect(tape).toContain('Output docs/assets/demo.gif');
  for(const beat of ['pitbox init','pitbox adopt','pitbox sync','pitbox harness audit'])expect(tape).toContain(beat);
  expect(seed).toContain('demo-env.sh');
  expect(read('docs/assets/demo-env.sh')).toContain('DEMO_HOME=/tmp/pitbox-demo-home');
  expect(read('README.md')).not.toContain('Demo GIF pending');
  expect(read('README.md')).not.toContain('docs/assets/demo.gif');
});

it('invites teams to a GitHub Discussion and ships no email address',()=>{
  const text=read('README.md');
  expect(text).toContain('Teams: setup help and team features, open a [GitHub Discussion](https://github.com/elmokirk/pitbox/discussions).');
  expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/);
});

it('lists exactly the stable commands reported by help',()=>{
  const result=spawnSync(process.execPath,[path.join(repo,'scripts/skillctl.mjs'),'--help','--json'],{encoding:'utf8'});
  expect(result.status).toBe(0);
  const stable=Object.entries(JSON.parse(result.stdout).data.tiers).filter(([,tier])=>tier==='stable').map(([name])=>name).sort();
  const statement=read('README.md').split('\n').find(line=>/^[A-Z][a-z]+ commands carry/.test(line))?.split('. Everything else')[0]||'';
  expect([...statement.matchAll(/`([^`]+)`/g)].map(([,name])=>name).filter(name=>name!=='pitbox --help'&&name!=='stable').sort()).toEqual(stable);
});

it('keeps source-folder, shared-target and retired-state limits explicit',()=>{
  const text=read('README.md');
  expect(text).toContain('marks the Skill **Off**');
  expect(text).toContain('Its source stays under `skills/active/`');
  expect(text).toContain('Retired is a separate manual lifecycle state');
  expect(text).toContain('it does not prove installed copies were removed');
  expect(text).toContain('Codex, Grok Build, OpenCode and Pi together');
  // Shared-folder details belong beside target selection, outside the diagram.
  expect(section(text,'Quickstart')).toContain('General agents is the shared Skills folder');
  expect(text).toContain('Pi reads General agents natively');
});

it('offers one four-command first success with a visible audit result',()=>{
  const text=read('README.md'),install=section(text,'Install'),quick=section(text,'Quickstart');
  expect(install).toContain('Git is recommended for workspace history');
  expect(quick).toContain('Review and confirm');
  expect(quick).toContain('With Git installed');
  expect(quick).toContain('fresh terminal outside an existing Pitbox workspace');
  expect(quick).toContain('PITBOX_ROOT` unset');
  expect(quick).toContain('keep the default `~/pitbox` folder');
  expect(quick).toContain('Claude Code column should say **In sync**');
  expect(quick).toContain('Missing installations in other agents are expected');
  expect(quick).toContain('For the shared target, check **General agents** instead');
  expect(quick).not.toMatch(/after.*publication|current candidate|archive/i);
  expect(quick.match(/```bash\n([\s\S]*?)```/)[1].trim().split('\n')).toEqual([
    'npm install --global @pitbox/cli','pitbox init','pitbox sync pitbox --target claude-code','pitbox harness audit --skill pitbox'
  ]);
  expect(text).not.toContain('<!-- e2e:maintenance -->');
});

it('runs the documented strict scan after installation in a temporary workspace',()=>{
  const command=section(read('README.md'),'Safety model and limits').match(/```bash\npitbox (scan pitbox --strict)\n```/)?.[1];
  expect(command).toBeTruthy();
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-readme-scan-'));
  const cli=path.join(repo,'scripts/skillctl.mjs'),workspace=path.join(parent,'workspace');
  const env={...process.env,HOME:parent,USERPROFILE:parent,PITBOX_ROOT:workspace};
  try{
    const init=spawnSync(process.execPath,[cli,'init',workspace,'--yes','--json'],{env,encoding:'utf8'});
    expect(init.status,init.stdout+init.stderr).toBe(0);
    const scan=spawnSync(process.execPath,[cli,...command.split(' ')],{env,encoding:'utf8'});
    expect(scan.status,scan.stdout+scan.stderr).toBe(0);expect(scan.stdout).toContain('pitbox');
  }finally{fs.rmSync(parent,{recursive:true,force:true});}
});

it('keeps Pack publication details in the Pack guide and plans only in Roadmap',()=>{
  const text=read('README.md');
  expect(section(text,'Install')).not.toContain('provenance');
  expect(section(text,'Features')).toContain('(docs/site/how-to/publish-a-pack.md)');
  expect(read('docs/site/how-to/publish-a-pack.md')).toContain('provenance set');
  expect(section(text,'Roadmap')).toContain('[public roadmap](docs/site/roadmap.md)');
  for(const file of ['README.md','SECURITY.md'])expect(read(file)).toContain('The scan is a tripwire, not a review; read a source before you ingest it.');
});

it('keeps add selection and bare-command guidance with daily management',()=>{
  const text=section(read('README.md'),'Sync and manage');
  expect(text).toContain('Bare `pitbox` shows status and next steps');
  expect(text).toContain('pitbox add <source> --skill <name>');
});

// The README ships with publication. Pending badges stay in an HTML comment for the maintainer.
it('leads with npm and confines archive installation to the maintainer pre-release section',()=>{
  const text=read('README.md'),visible=text.replace(/<!--[\s\S]*?-->/g,'');
  expect(visible).not.toMatch(/release candidate|before repository publication|reviewed archive|after npm publication/i);
  expect(visible).not.toContain('https://img.shields.io/npm/v/@pitbox/cli');
  expect(visible).not.toContain('ci.yml/badge.svg');
  const comments=text.match(/<!--[\s\S]*?-->/g).join('\n');
  expect(comments).toContain('https://img.shields.io/npm/v/@pitbox/cli');
  expect(comments).toContain('https://github.com/elmokirk/pitbox/actions/workflows/ci.yml/badge.svg');
  const installation=read('docs/site/getting-started/installation.md');
  expect(installation).not.toContain('Release candidate.');
  expect(installation).toContain('npm install --global @pitbox/cli');
  const [userPath,maintainerPath]=installation.split('## Maintainers: pre-release installation');
  expect(userPath).not.toMatch(/candidate|archive|publication|pre-release/i);
  expect(userPath.indexOf('npm install --global @pitbox/cli')).toBeLessThan(userPath.indexOf('pitbox init'));
  expect(maintainerPath).toContain('### Install a reviewed local archive before npm publication');
  expect(maintainerPath).toContain("createHash('sha256')");
  expect(maintainerPath).toContain('stop if they differ');
  expect(maintainerPath).toContain('npm install --global --ignore-scripts');
  for(const file of ['docs/site/getting-started/agent-setup.md','docs/site/how-to/new-machine.md']){
    expect(read(file),file).not.toMatch(/unpublished candidate|before npm publication|after publication|reviewed local archive/i);
  }
  expect(text).not.toContain('CI is configured for Linux, macOS and Windows');
});

it('keeps troubleshooting actions before maintainer implementation contracts',()=>{
  const text=read('docs/site/how-to/troubleshoot.md'),userPath=text.split('## Maintainers:')[0];
  const verification=section(userPath,'Installation verification after changes');
  expect(verification).toContain('wait for **Installations verified**');
  expect(verification).toContain('keep the receipt and choose Refresh');
  expect(verification).toContain('Do not repeat the change just to refresh its display');
  expect(userPath).not.toMatch(/GET request|unit_count|name_count|Nuxt UI controls|atomic transaction/);
  expect(text).toContain('## Maintainers: UI report refresh');
  expect(text).toContain('## Maintainers: import conflict fields');
  expect(text).toContain('At most 20 conflict items and 20 collision warnings');
});

it('qualifies Git setup and keeps the README and docs index launch claims current', () => {
  expect(read('docs/site/guide/workspaces.md')).toContain('when Git is available');
  expect(read('docs/site/how-to/new-machine.md')).not.toContain('ready in minutes');
  const readme = read('README.md');
  const index = read('docs/site/index.md');
  expect(section(readme, 'Roadmap')).toContain([
    '- Next (v0.1.1) plans a Gemini CLI extension, a Grok Build plugin, a Skill Switch column, an update badge and faster loading.',
    '- Later (v0.2) plans a local Pitbox service, Pi and Grok Build Connect, project tracking, settings in the app and verified host-side opt-out. A `pitbox bootstrap` command depends on user testing.'
  ].join('\n'));
  expect(readme).toContain('The eight MCP tools let agents search, read Skill details, propose Skill edits and request installations.');
  expect(index).toContain('eight tools for registry reads and reviewed agent requests');
  expect(index).toContain('Open **Review N Skills** from the Inbox to activate new Skills by Source and install them in one pass.');
  expect(readme.trimEnd().split('\n').length).toBeLessThanOrEqual(210);
});

it('presents the first release as one 0.1.0 section with a product-area overview',()=>{
  const text=read('CHANGELOG.md');
  expect(text.match(/^## /gm)).toEqual(['## ']);
  expect(text).toContain('## 0.1.0\n');
  expect(text).not.toContain('## Unreleased');
  expect(text.match(/^###+ .+$/gm)).toEqual(['### Added','### Changed','### Removed','### Fixed','### Release overview','#### Security','#### Added','#### Known limitations']);
  for(const area of ['CLI','Safety','Agents and MCP','Plugins','Local UI','Packs'])expect(text).toContain('**'+area+'**');
});
