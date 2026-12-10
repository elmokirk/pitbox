import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'yaml';

const root=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

it('gives readers badges, a small Mermaid flow and a feature lookup table',()=>{
  const text=read('README.md');
  expect(text).toContain('All your Skills. One home. Every agent.');
  for(const badge of ['/badge/license-MIT','/badge/node-%3E%3D22.20','/badge/runtime%20deps-2'])expect(text).toContain(`https://img.shields.io${badge}`);
  const flow=text.match(/```mermaid\n([\s\S]*?)```/)?.[1];
  expect(flow).toMatch(/^flowchart (LR|TD)/);
  for(const phrase of ['Import or adopt Skills','Review files and scan findings','Activate reviewed Skills','Confirm the installation plan','Install copies in your agents'])expect(flow).toContain(phrase);
  expect(flow.match(/-->/g)).toHaveLength(4);
  expect(flow).not.toContain('General agents');
  expect(text).toContain('| Benefit | What you get |');
  const features=text.split('## Features\n')[1]?.split('\n## ')[0];
  for(const phrase of ['Review before installation','Catch changed copies','BM25','Improve descriptions','exact duplicate content','MCP','Track versions and updates','Choose where Skills run','Review in your browser','Share selected Skills'])expect(features).toContain(phrase);
  const roadmap=text.match(/^## Roadmap\n([\s\S]*?)(?=^## |$(?![\s\S]))/m)?.[1];
  expect(roadmap).toContain('- Exploring covers reusable agent definitions, MCP configuration sync and a separate Skill Lab add-on.');
  expect(text.replace(roadmap,'')).not.toContain('Skill Lab');
  expect(text.trimEnd().split('\n').length).toBeLessThanOrEqual(210);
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
