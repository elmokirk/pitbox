import { expect, it } from 'vitest';
import fs from 'node:fs';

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
