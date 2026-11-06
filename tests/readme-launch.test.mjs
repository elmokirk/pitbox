// README launch panel, comparison tables, demo tape and the Teams line.
import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import {spawnSync} from 'node:child_process';

const repo=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(repo,file),'utf8');

it('opens with the product panel and the shipped scan sentence',()=>{
  const readme=read('README.md');
  // The opening panel must also carry the one-command install, so a reader sees
  // the npx-equivalent path before any three-step walkthrough.
  const first=readme.split('\n').slice(0,26).join('\n');
  for(const phrase of ['workspace of Agent Skills','two or more coding agents','harness (','One agent','npx skills','npm i -g pitbox','pitbox init','pitbox sync pitbox --target claude-code','asks before','--yes','--install claude-code','in one command'])expect(first).toContain(phrase);
  expect(readme).toContain('Every Skill is scanned on ingest, adopt and update, and before sync.');
  expect(first).toContain('(docs/assets/pitbox-hero.gif)](docs/assets/pitbox-hero.mp4)');
  for(const file of ['docs/assets/pitbox-hero.gif','docs/assets/pitbox-hero.mp4','docs/site/assets/local-ui-skills.png'])expect(fs.existsSync(path.join(repo,file)),file).toBe(true);
});

it('compares against npx skills and names the alternatives as checked facts',()=>{
  const readme=read('README.md');
  expect(readme).toContain('| Job to be done | `npx skills` | Harness-native | Pitbox |');
  expect(readme).toContain('Alternatives (checked 2026-10-22)');
  for(const name of ['HarnessKit','tackroom','skillstash','skilldock','skillwarden','skillgate'])expect(readme,`alternative table row for ${name}`).toContain(`| [${name}](https://`);
});

it('ships the optional demo recording sources while the hero film leads the README',()=>{
  const tape=read('docs/assets/demo.tape'),seed=read('docs/assets/demo-seed.sh');
  expect(tape).toContain('Output docs/assets/demo.gif');
  for(const beat of ['pitbox init','pitbox adopt','pitbox sync','pitbox harness audit'])expect(tape,`demo beat ${beat}`).toContain(beat);
  // The seed is deterministic and disposable: fixed /tmp paths, no real home.
  expect(seed).toContain('demo-env.sh');
  expect(read('docs/assets/demo-env.sh')).toContain('DEMO_HOME=/tmp/pitbox-demo-home');
  expect(read('README.md')).not.toContain('Demo GIF pending');
  expect(read('README.md')).not.toContain('docs/assets/demo.gif');
});

it('invites teams to a GitHub Discussion and ships no email address',()=>{
  const readme=read('README.md');
  expect(readme).toContain('Teams: setup help and team features, open a [GitHub Discussion](https://github.com/elmokirk/pitbox/discussions).');
  expect(readme).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/);
});

it('R2.4 lists exactly the stable commands reported by help',()=>{
  const result=spawnSync(process.execPath,[path.join(repo,'scripts/skillctl.mjs'),'--help','--json'],{encoding:'utf8'});
  expect(result.status).toBe(0);
  const stable=Object.entries(JSON.parse(result.stdout).data.tiers).filter(([,tier])=>tier==='stable').map(([name])=>name).sort();
  const statement=read('README.md').split('\n').find(line=>line.startsWith('Seven commands carry'))?.split('. Everything else')[0]||'';
  expect([...statement.matchAll(/`([^`]+)`/g)].map(([,name])=>name).filter(name=>name!=='pitbox --help'&&name!=='stable').sort()).toEqual(stable);
});

it('R2.5 describes the verified deactivation lifecycle',()=>{
  expect(read('README.md')).toContain('marks it staged (in-progress) again (the folder stays in `skills/active/`)');
});

it('R2.6 initializes once and continues Quickstart in that workspace',()=>{
  const text=read('README.md'),install=text.split('## Install')[1].split('## Quickstart')[0],quick=text.split('## Quickstart')[1].split('## Security scan')[0];
  expect(install).toContain('Git is recommended for workspace history');
  expect(quick).not.toMatch(/^pitbox init/m);
  expect(quick).toContain('cd ~/pitbox');
  expect(quick).toContain('workspace from the first install');
});

it('R2.7 runs the documented scan example after installation',()=>{
  const section=read('README.md').split('## Security scan')[1].split('## Everyday commands')[0];
  const command=section.match(/```bash\npitbox (scan pitbox --strict)\n```/)?.[1];
  expect(command).toBeTruthy();
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-readme-scan-'));
  const cli=path.join(repo,'scripts/skillctl.mjs'),workspace=path.join(parent,'workspace');
  const env={...process.env,HOME:parent,USERPROFILE:parent,PITBOX_ROOT:workspace};
  try{
    const init=spawnSync(process.execPath,[cli,'init',workspace,'--yes','--json'],{env,encoding:'utf8'});
    expect(init.status,init.stdout+init.stderr).toBe(0);
    const scan=spawnSync(process.execPath,[cli,...command.split(' ')],{env,encoding:'utf8'});
    expect(scan.status,scan.stdout+scan.stderr).toBe(0);
    expect(scan.stdout).toContain('pitbox');
  }finally{fs.rmSync(parent,{recursive:true,force:true});}
});

it('R2.8 keeps Pack publication details in the Pack section',()=>{
  const text=read('README.md');
  expect(text.split('## Install')[1].split('## Quickstart')[0]).not.toContain('provenance');
  expect(text.split('## Packs')[1]?.split('## ')[0]).toContain('provenance set');
});

it('R2.9 links the public roadmap without duplicating plans',()=>{
  expect(read('README.md').split('## Roadmap\n')[1].split('## Limits')[0].trim()).toBe('See the [public roadmap](docs/site/roadmap.md).');
});

it('R2.10 explains scanning as a tripwire and source review',()=>{
  for(const file of ['README.md','SECURITY.md'])expect(read(file)).toContain('The scan is a tripwire, not a review; read a source before you ingest it.');
});

it('R2.15 shows six harnesses, factual installer cells, linked alternatives and consistent Git guidance',()=>{
  const text=read('README.md'),diagram=text.match(/```text\n([\s\S]*?)```/)[1];
  for(const harness of ['Claude Code','GitHub Copilot','Codex','Cursor','OpenCode','Pi'])expect(diagram).toContain(harness);
  expect(text).toContain('| Keep the source of truth in your own Git | installs from any repository |');
  expect(text).toContain('| Turn a Skill off without deleting it | `npx skills remove` |');
  const alternatives=text.split('### Alternatives')[1].split('## Roadmap')[0];
  expect([...alternatives.matchAll(/\]\(https:\/\/[^)]+\)/g)]).toHaveLength(6);
  expect(text).not.toContain('The command is `pitbox`.');
  for(const file of ['README.md','docs/site/getting-started/installation.md'])expect(read(file)).toContain('Git is recommended for workspace history');
});

it('R3.7 deactivation keeps source folder',()=>{
  expect(read('README.md')).toContain('marks it staged (in-progress) again (the folder stays in `skills/active/`)');
});

it('R3.8 add belongs with commands',()=>{
  const text=read('README.md'),commands=text.split('## Everyday commands')[1].split('## Packs')[0],packs=text.split('## Packs')[1].split('## Extend')[0];
  expect(commands.split('\n').find(line=>line.startsWith('|')&&line.includes('pitbox add'))).toContain('bare `pitbox`');
  expect(commands).toContain('--skill <name>');
  expect(packs).not.toContain('bare `pitbox`');
});

it('R3.11 CI badge replaces note',()=>{
  const text=read('README.md');
  expect(text.split('\n').slice(0,5).join('\n')).toContain('[![CI](https://github.com/elmokirk/pitbox/actions/workflows/ci.yml/badge.svg)](https://github.com/elmokirk/pitbox/actions/workflows/ci.yml)');
  expect(text).not.toContain('CI is configured for Linux, macOS and Windows');
});

it('presents the first release by product area with current unreleased fixes',()=>{
  const text=read('CHANGELOG.md');
  expect(text.match(/^## /gm)).toHaveLength(2);
  expect(text).toContain('## Unreleased\n\n### Added\n');
  expect(text).toContain('## 0.1.0\n');
  expect(text.match(/^### .+$/gm)).toEqual(['### Added','### Fixed','### Added','### Known limitations']);
  for(const area of ['CLI','Safety','Agents and MCP','Plugins','Local UI','Packs'])expect(text).toContain('**'+area+'**');
});
