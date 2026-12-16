import {describe, it, expect} from 'vitest';
import fs from 'node:fs';
import {parse} from 'yaml';

const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
// Plan 0.1.1: the agent runbook moved to How-To; Getting Started is the runnable human journey (AC-H2).
const guidePath = 'docs/site/how-to/agent-setup.md';

describe('agent setup documentation', () => {
  it('ships an agent guide with valid How-To frontmatter and related pages', () => {
    const guide = read(guidePath);
    const header = guide.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    expect(header).not.toBeNull();
    const metadata = parse(header[1]);
    expect(metadata.title).toBeTypeOf('string');
    expect(metadata.title.length).toBeGreaterThan(0);
    expect(metadata.description).toBeTypeOf('string');
    expect(metadata.description.length).toBeGreaterThan(0);
    expect(metadata.navigation.group).toBe('How-To');
    expect(Number.isInteger(metadata.navigation.order)).toBe(true);
    const links = [...guide.matchAll(/\]\(([^)#]+\.md)(?:#[^)]*)?\)/g)].map(([, link]) => link);
    expect(new Set(links).size).toBeGreaterThanOrEqual(3);
  });

  it('makes the guide discoverable from the agent index and installation entry points', () => {
    for (const file of ['README.md', 'docs/site/index.md', 'docs/site/getting-started/installation.md']) {
      expect(read(file), file).toMatch(/\]\([^)]*how-to\/agent-setup\.md\)/);
    }
    // llms.txt may still name the Getting Started path, which keeps a pointer page to the guide.
    expect(read('llms.txt').split(/\r?\n/).find(line => line.startsWith('- ')))
      .toMatch(/^- \[Agent setup: start here\]\(docs\/site\/(?:how-to|getting-started)\/agent-setup\.md\): install and set up Pitbox safely for your user$/);
    expect(read('docs/site/getting-started/agent-setup.md')).toContain('(../how-to/agent-setup.md)');
  });

  it('leads the README with installation from npm', () => {
    // Consume whole fenced blocks so the Mermaid closing fence is not mistaken for a shell block.
    const firstBlock = [...read('README.md').matchAll(/^```([a-z]*)\r?\n([\s\S]*?)^```/gm)]
      .find(([, language]) => ['', 'bash', 'sh', 'shell'].includes(language))?.[2];
    expect(firstBlock).toMatch(/^npm (?:install --global|i -g) @pitbox\/cli\s*$/m);
    expect(firstBlock).not.toContain('.tgz');
  });

  it('documents only commands from the CLI router', () => {
    const cli = read('scripts/skillctl.mjs');
    const start = cli.indexOf('const routeOptions={');
    const end = cli.indexOf('\n};', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const routes = new Set([...cli.slice(start, end).matchAll(/(?:'([^']+)'|([a-z][a-z0-9-]*))\s*:\s*\[/g)]
      .map(([, quoted, plain]) => quoted || plain));
    const commands = [...read(guidePath).matchAll(/\bpitbox[ \t]+([a-z][a-z0-9-]*(?:[ \t]+[a-z][a-z0-9-]*)?)/g)]
      .map(([, command]) => command.replace(/[ \t]+/g, ' '));
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      expect(routes.has(command) || routes.has(command.split(' ')[0]), `unrouted command: pitbox ${command}`).toBe(true);
    }
  });
});
