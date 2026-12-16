import { expect, it } from 'vitest';
import fs from 'node:fs';

it('documents the final local UI feedback and advisory external Skill routing',()=>{
  const read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
  // README word budget (plan 0.1.1 AC-H3): the import entry is named in the docs index and the UI guides.
  for(const file of ['docs/site/index.md','docs/site/how-to/use-the-local-ui.md','docs/site/reference/adoption-selection.md']){
    expect(read(file),file).toContain('Bring installed Skills…');
    expect(read(file),file).not.toContain('Bring all into workspace');
  }
  expect(read('docs/site/how-to/use-the-local-ui.md')).toContain('human-readable size');
  for(const file of ['docs/site/how-to/install-plugins.md','docs/site/how-to/connect-agents.md','docs/site/how-to/agent-setup.md']){
    const text=read(file);
    for(const fragment of ['pitbox add <source>','--install <targets>','--yes --expect','without MCP','before falling back'])expect(text,file).toContain(fragment);
  }
});

it('documents provenance columns in use-the-local-ui', () => {
  const text = fs.readFileSync(new URL('../docs/site/how-to/use-the-local-ui.md', import.meta.url), 'utf8');
  for (const column of ['Declared author', 'Verified owner', 'Bundle', 'Prefix', 'Source date']) {
    expect.soft(text, column).toContain(`**${column}**`);
  }
  expect.soft(text).toMatch(/The table shows \*\*Version\*\* by default/);
  expect.soft(text).toMatch(/Use \*\*Columns\*\* to change what this browser displays/);
  expect.soft(text).toMatch(/\[[^\]]+\]\(\.\.\/reference\/source-provenance\.md\)/);
});

it('explains how to reveal provenance columns and interpret the source date', () => {
  const text = fs.readFileSync(new URL('../docs/site/reference/source-provenance.md', import.meta.url), 'utf8');
  expect(text).toMatch(/Use \*\*Columns\*\* to restore hidden provenance columns\s+or show \*\*Version\*\*/);
  expect(text).toMatch(/source date shows the verified change date when available, or \*\*imported\*\*\s+followed by the import date/);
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
  expect(readme).not.toContain('**Local web UI.**');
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

const featureMap='docs/product/FEATURE-MAPPING.md';
const publicMap='docs/product/public/FEATURE-MAPPING.md';
const docsUrl=file=>new URL('../'+file,import.meta.url);
const featureMaps=fs.existsSync(docsUrl('export-allowlist.txt'))?[featureMap,publicMap]:[featureMap];

it('documents import filters, explicit High acceptance, and Inbox recovery',()=>{
  for(const file of ['docs/site/index.md','docs/site/how-to/use-the-local-ui.md','docs/site/reference/adoption-selection.md',...featureMaps]){
    const text=fs.readFileSync(docsUrl(file),'utf8');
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
  for(const file of ['docs/site/index.md','docs/site/how-to/use-the-local-ui.md',...featureMaps]){
    const source=docsUrl(file===publicMap?featureMap:file);
    const links=[...fs.readFileSync(docsUrl(file),'utf8').matchAll(/\]\(([^()\s]*adoption-selection\.md#[^()\s]+)\)/g)]
      .map(match=>new URL(match[1],source).href);
    expect(links,file).toContain(`${reference.href}#${anchor}`);
  }
});
