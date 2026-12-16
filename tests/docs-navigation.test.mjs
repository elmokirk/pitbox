import {expect, it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'yaml';
import {readAllowlist, selectFiles} from '../scripts/commands/export.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const allowlist = path.join(root, 'export-allowlist.txt');
// Exported checkouts contain only the selected pages and no export policy file.
const sourceCheckout = fs.existsSync(allowlist);
const files = sourceCheckout
  ? selectFiles(root, readAllowlist(allowlist)).entries.map(entry => entry.rel)
  : fs.readdirSync(path.join(root, 'docs/site'), {recursive: true})
    .map(file => `docs/site/${file.replaceAll(path.sep, '/')}`);
const publicFiles = sourceCheckout ? new Set(files) : null;
const pages = files.filter(file => file.startsWith('docs/site/') && file.endsWith('.md'));
const links = text => [...text.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)]
  .map(([, target]) => target).filter(target => !/^[a-z][a-z0-9+.-]*:/i.test(target));
const anchors = text => {
  const counts = new Map();
  return [...text.replace(/```[\s\S]*?```/g, '').matchAll(/^#{1,6}\s+(.+)/gm)].map(([, heading]) => {
    const slug = heading.toLowerCase().replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}_\-\s]/gu, '').trim().replace(/\s/g, '-');
    const count = counts.get(slug) || 0;
    counts.set(slug, count + 1);
    return count ? `${slug}-${count}` : slug;
  });
};

it('links public tasks once and keeps the old setup entry as a compatibility page', () => {
  const index = read('docs/site/index.md');
  const targets = links(index).map(target => target.split('#')[0]);
  expect(targets).not.toContain('how-to/install-with-an-agent.md');
  expect(read('docs/site/how-to/install-with-an-agent.md')).toContain('(./agent-setup.md)');
  const headings = [...index.matchAll(/^## (.+)$/gm)].map(([, heading]) => heading);
  expect(headings).toEqual(['Start here','Everyday tasks','Connect agents','Troubleshoot','Concepts','Reference','Maintainers']);
  // Pointer pages keep older links working; the index links their targets instead (plan 0.1.1 moved agent setup to How-To).
  for (const page of pages.filter(page => !['docs/site/index.md','docs/site/how-to/install-with-an-agent.md','docs/site/getting-started/agent-setup.md'].includes(page))) {
    expect(targets.filter(target => target === page.slice('docs/site/'.length)), page).toHaveLength(1);
  }
});

it('resolves relative public documentation links inside the exported product', () => {
  const failures = [];
  for (const page of pages) {
    for (const target of links(read(page))) {
      const [file, fragment] = target.split('#').map(decodeURIComponent);
      const resolved = file ? path.relative(root, path.resolve(root, path.dirname(page), file)).replaceAll(path.sep, '/') : page;
      if (path.isAbsolute(resolved) || resolved.startsWith('../') || publicFiles && !publicFiles.has(resolved)
        || !fs.existsSync(path.join(root, resolved))
        || fragment && resolved.endsWith('.md') && !anchors(read(resolved)).includes(fragment)) failures.push(`${page}: ${target}`);
    }
  }
  expect(failures).toEqual([]);
});

it('keeps public page metadata, related links and navigation positions consistent', () => {
  const positions = new Set();
  for (const page of pages) {
    const text = read(page);
    const metadata = parse(text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '');
    expect(metadata?.title, page).toBeTypeOf('string');
    expect(metadata?.description, page).toBeTypeOf('string');
    expect(Number.isInteger(metadata?.navigation?.order), page).toBe(true);
    const position = `${metadata.navigation.group}:${metadata.navigation.order}`;
    expect(positions.has(position), `${page}: duplicate ${position}`).toBe(false);
    positions.add(position);
    expect(new Set(links(text).map(target => target.split('#')[0]).filter(target => target.endsWith('.md'))).size, page)
      .toBeGreaterThanOrEqual(3);
  }
});
