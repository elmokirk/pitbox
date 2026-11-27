import { expect, it } from 'vitest';
import fs from 'node:fs';

it('documents the final local UI feedback and advisory external Skill routing',()=>{
  const read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
  for(const file of ['README.md','docs/site/index.md','docs/site/how-to/use-the-local-ui.md','docs/site/reference/adoption-selection.md']){
    expect(read(file),file).toContain('Bring installed Skills…');
    expect(read(file),file).not.toContain('Bring all into workspace');
  }
  expect(read('docs/site/how-to/use-the-local-ui.md')).toContain('human-readable size');
  for(const file of ['docs/site/how-to/install-plugins.md','docs/site/how-to/connect-agents.md','docs/site/getting-started/agent-setup.md']){
    const text=read(file);
    for(const fragment of ['pitbox add <source>','--install <targets>','--yes --expect','without MCP','before falling back'])expect(text,file).toContain(fragment);
  }
});

it.each(['use-the-local-ui', 'manage-skills-in-ui'])('documents provenance columns in %s', page => {
  const text = fs.readFileSync(new URL(`../docs/site/how-to/${page}.md`, import.meta.url), 'utf8');
  for (const column of ['Declared author', 'Verified owner', 'Library', 'Prefix', 'Source date']) {
    expect.soft(text, column).toContain(`**${column}**`);
  }
  expect.soft(text).toMatch(/Use \*\*Columns\*\* to show \*\*Version\*\*/);
  expect.soft(text).toMatch(/\[[^\]]+\]\(\.\.\/reference\/source-provenance\.md\)/);
});

it('links the published local-UI guide and removes obsolete product claims and landing files',()=>{
  for(const file of ['docs/site/index.md','docs/site/capabilities.md']){
    const text=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
    expect(text).toContain('(how-to/use-the-local-ui.md)');
    expect(text).not.toMatch(/\(how-to\/(?:manage-skills-in-ui|customize-ui-theme|run-frontend-checks)\.md\)/);
    expect(text).not.toContain('| Bounded frontend checks |');
  }
  expect(fs.existsSync(new URL('../ui/public/landing',import.meta.url))).toBe(false);
  const readme=fs.readFileSync(new URL('../README.md',import.meta.url),'utf8');
  expect(readme).not.toMatch(/not part of v0.1|local web UI is not included/);
  expect(readme.split('## Roadmap')[1].split('## Limits')[0]).not.toContain('**Local web UI.**');
});

it('runs the built HTTP checks in CI after packaging and fails if the build is missing',()=>{
  const ci=fs.readFileSync(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8');
  expect(ci.indexOf('vitest.mjs run tests/ui-built.test.mjs')).toBeGreaterThan(ci.indexOf('npm run test:gate'));
  expect(ci).toContain('PITBOX_REQUIRE_BUILT_UI:');
});

it('keeps published docs, README and CHANGELOG free of encoding damage',()=>{
  const roots=['docs/site','README.md','CHANGELOG.md'];
  const files=[];
  const walk=p=>{const full=new URL('../'+p,import.meta.url);if(fs.statSync(full).isDirectory())for(const name of fs.readdirSync(full))walk(p+'/'+name);else if(/\.(md|mjs|ts|vue)$/.test(p))files.push(p);};
  roots.forEach(walk);
  for(const file of files)expect(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),file).not.toMatch(/[ÂÃâ][\u0080-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013-\u203a\u20ac\u2122]/);
});

it('documents import filters, explicit High acceptance, and Inbox recovery',()=>{
  for(const file of ['docs/site/index.md','docs/site/how-to/use-the-local-ui.md','docs/site/reference/adoption-selection.md','docs/product/FEATURE-MAPPING.md']){
    const text=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
    for(const claim of ['Review findings','Leave out','Accept High findings','View Inbox','Reload catalog']){
      expect.soft(text,file).toContain(claim);
    }
    expect.soft(text,file).not.toMatch(/High findings block the batch|Confirm the strict plan|View Skills and Import more/);
  }
});

it('resolves import review links to the adoption reference heading',()=>{
  const heading='Review findings before adding to Inbox';
  const reference=new URL('../docs/site/reference/adoption-selection.md',import.meta.url);
  expect(fs.readFileSync(reference,'utf8').split(/\r?\n/)).toContain(`## ${heading}`);
  const anchor=heading.toLowerCase().replaceAll(' ','-');
  for(const file of ['docs/site/index.md','docs/site/how-to/use-the-local-ui.md','docs/product/FEATURE-MAPPING.md']){
    const source=new URL('../'+file,import.meta.url);
    const links=[...fs.readFileSync(source,'utf8').matchAll(/\]\(([^()\s]*adoption-selection\.md#[^()\s]+)\)/g)]
      .map(match=>new URL(match[1],source).href);
    expect(links,file).toContain(`${reference.href}#${anchor}`);
  }
});
