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
  // Plan 0.1.1 AC-H3: the three statements follow the definition, before the badges.
  for(const statement of ['**Nothing gets lost.**','**Pitbox checks what is applied, not who applies it.**','**Load few, find the rest.**'])
    expect(text.indexOf(statement),statement).toBeLessThan(text.indexOf('img.shields.io'));
  expect(text.indexOf('two or more coding agents')).toBeLessThan(text.indexOf('img.shields.io'));
  expect(intro).toContain('A Skill is a folder');
  expect(intro).toContain('A workspace is your');
  expect(intro).toContain('two or more coding agents');
  expect(section(text,'Why Pitbox')).toContain('One agent');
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
  expect(read('docs/assets/README.md')).toContain('user-attachments URL on its own line');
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
  // Vendor statements carry a version or a check date (plan 0.1.1, vendor fact base of 2026-12-15).
  expect(comparison).toMatch(/checked 2026-\d\d-\d\d/);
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
  // Plan 0.1.1: the invitation promises a conversation, not team features (the README names no team access).
  expect(text).toContain('Teams: let\'s talk in a [GitHub Discussion](https://github.com/elmokirk/pitbox/discussions).');
  expect(text).not.toMatch(/team features/i);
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
  // Plan 0.1.1 AC-H3: the README names the shared folder; the lifecycle limits live in the lifecycle guide.
  expect(section(read('README.md'),'Quickstart')).toContain('Codex, Grok Build, OpenCode and Pi share one folder');
  const text=read('docs/site/guide/skill-lifecycle.md');
  expect(text).toContain('marks the Skill **Off**');
  expect(text).toContain('Its source stays under `skills/active/`');
  expect(text).toContain('Retired is a separate manual lifecycle state');
  expect(text).toContain('it does not prove installed copies were removed');
  expect(text).toContain('Codex, Grok Build, OpenCode and Pi together');
  expect(text).toContain('Pitbox counts Pi as a reader of General agents');
});

it('adds one Skill to one agent first and compares with a visible audit result',()=>{
  // Plan 0.1.1 AC-H3: the first run adds one Skill to one agent and compares; Sources and Packs come later.
  const text=read('README.md'),quick=section(text,'Quickstart');
  expect(quick).toContain('Git is recommended for workspace history');
  expect(quick).toContain('a Git repository when Git is installed');
  expect(quick).toContain('**In sync**');
  expect(quick).toContain('**Diverged from workspace**');
  expect(quick).not.toMatch(/after.*publication|current candidate|archive/i);
  expect(quick.match(/```bash\n([\s\S]*?)```/)[1].trim().split('\n')).toEqual([
    'npm install --global @pitbox/cli','pitbox init --yes',
    'pitbox add anthropics/skills/frontend-design --install claude-code',
    'pitbox add anthropics/skills/frontend-design --install claude-code --yes',
    'pitbox harness audit --skill frontend-design'
  ]);
  expect(text).not.toContain('<!-- e2e:maintenance -->');
});

it('runs the documented strict scan after installation in a temporary workspace',()=>{
  // The strict scan example lives in the security scan guide (README word budget, plan 0.1.1 AC-H3).
  const command=read('docs/site/guide/security-scan.md').match(/```bash\npitbox (scan pitbox --strict)\n```/)?.[1];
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
  expect(section(text,'Quickstart')).not.toContain('provenance');
  expect(section(text,'Next steps')).toContain('(docs/site/how-to/publish-a-pack.md)');
  expect(read('docs/site/how-to/publish-a-pack.md')).toContain('provenance set');
  expect(text).toContain('[roadmap](docs/site/roadmap.md)');
  expect(text).not.toContain('## Roadmap');
  for(const file of ['README.md','SECURITY.md'])expect(read(file)).toContain('The scan is a tripwire, not a review; read a source before you ingest it.');
});

it('keeps add selection and bare-command guidance with daily management',()=>{
  // Moved from the README to the command reference (README word budget, plan 0.1.1 AC-H3).
  const text=read('docs/site/reference/commands.md');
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
  for(const file of ['docs/site/how-to/agent-setup.md','docs/site/how-to/new-machine.md']){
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
  // Plan 0.1.1: the README no longer restates roadmap lanes; the roadmap page is the one place for plans.
  expect(read('docs/site/roadmap.md')).not.toContain('Next covers v0.1.1');
  expect(readme).toContain('In request mode the agent has only the eight MCP tools');
  expect(index).toContain('eight tools for registry reads and reviewed agent requests');
  expect(index).toContain('Open **Review N Skills** from the Inbox to activate new Skills by Source and install them in one pass.');
  expect(readme.trimEnd().split('\n').length).toBeLessThanOrEqual(210);
});

it('presents the releases newest first, with 0.1.0 keeping its product-area overview',()=>{
  const text=read('CHANGELOG.md');
  expect(text.match(/^## .+$/gm)).toEqual(['## 0.1.1','## 0.1.0']);
  expect(text).not.toContain('## Unreleased');
  const first=text.split('## 0.1.0\n')[1];
  expect(first.match(/^###+ .+$/gm)).toEqual(['### Added','### Changed','### Removed','### Fixed','### Release overview','#### Security','#### Added','#### Known limitations']);
  for(const area of ['CLI','Safety','Agents and MCP','Plugins','Local UI','Packs'])expect(text).toContain('**'+area+'**');
});
