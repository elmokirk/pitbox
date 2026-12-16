import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'yaml';

const root=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

it('gives readers badges and keeps the README under its word budget',()=>{
  // Plan 0.1.1 AC-H3: the flow diagram, feature table and roadmap lanes left the README for the docs index.
  const text=read('README.md');
  expect(text).toContain('All your Skills. One home. Every agent.');
  for(const badge of ['/badge/license-MIT','/badge/node-%3E%3D22.20','/badge/runtime%20deps-2'])expect(text).toContain(`https://img.shields.io${badge}`);
  expect(text).not.toContain('Skill Lab');
  expect(text.trimEnd().split('\n').length).toBeLessThanOrEqual(120);
});

it('links the workspace guide and resolves local documentation and asset links',()=>{
  expect(read('README.md')).toContain('(docs/site/guide/workspaces.md)');
  expect(read('docs/site/index.md')).toContain('(guide/workspaces.md)');
  expect(read('llms.txt')).toContain('(docs/site/guide/workspaces.md)');
  for(const file of ['README.md','docs/site/guide/workspaces.md']){
    const text=read(file).replace(/<!--[\s\S]*?-->/g,'');
    for(const [,target] of text.matchAll(/\]\(([^)]+)\)/g)){
      const local=target.split('#')[0];
      if(!local||/^https?:/.test(local))continue;
      expect(fs.existsSync(path.resolve(root,path.dirname(file),local)),`${file}: ${local}`).toBe(true);
    }
  }
  const guide=read('docs/site/guide/workspaces.md');
  const metadata=parse(guide.match(/^---\n([\s\S]*?)\n---/)[1]);
  expect(metadata.navigation.group).toBe('Guide');
  expect(metadata.navigation.order).toBeTypeOf('number');
  expect(metadata.title).toBeTruthy();expect(metadata.description).toBeTruthy();
  expect(new Set([...guide.matchAll(/\]\(([^)]+\.md)(?:#[^)]*)?\)/g)].map(([,target])=>target)).size).toBeGreaterThanOrEqual(3);
  for(const phrase of ['one workspace per person','Never sync two workspaces into the same agent folder','v0.1 does not warn','v0.2','PITBOX_ROOT','registry/skills.yaml','~/pitbox','~/.pitbox','git clone','Packs'])expect(guide).toContain(phrase);
});
