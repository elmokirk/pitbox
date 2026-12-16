// Plan 0.1.1 job H, "Docs truth": AC-H1 to AC-H5. Wording tests exist only for claims, removed terms and budgets (rule 7.6).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO, createSandbox, packedPackage, copyTree } from '../helpers/sandbox.mjs';

const boxes = [];
afterEach(() => {
  for (const b of boxes.splice(0)) b.cleanup();
});
const box = opts => {
  const b = createSandbox(opts);
  boxes.push(b);
  return b;
};
const read = rel => fs.readFileSync(path.join(REPO, rel), 'utf8');
function files(rel, ext = /\.(md|mdx|json|mjs|js|txt|yaml)$/) {
  const abs = path.join(REPO, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [rel];
  return fs
    .readdirSync(abs, { withFileTypes: true })
    .flatMap(e => (e.isDirectory() ? files(path.join(rel, e.name), ext) : ext.test(e.name) ? [path.join(rel, e.name)] : []));
}
const codeBlocks = text => [...text.matchAll(/```(?:sh|bash|shell|console|text)?\r?\n([\s\S]*?)```/g)].map(m => m[1]);
const mcpInstructions = sb => {
  const r = spawnSync(process.execPath, [sb.product.mcp], {
    env: sb.env,
    input:
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } }
      }) + '\n',
    encoding: 'utf8',
    timeout: 30000
  });
  return JSON.parse(r.stdout.trim().split('\n')[0]).result;
};

describe('plan 0.1.1 job H', () => {
  it('AC-H1 no retired identifier from tests/removed-terms.txt appears in README, docs, help, the operator Skill or plugins', () => {
    const terms = read('tests/removed-terms.txt')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('#'));
    expect(terms.length).toBeGreaterThan(0);
    const sb = box({ name: 'h1', init: false });
    const surfaces = [
      ...['README.md', ...files('docs'), ...files('examples/skills/pitbox'), ...files('plugins')].map(rel => [rel, read(rel)]),
      ['pitbox --help', sb.exec(['--help'], { json: false }).stdout],
      ['pitbox help all', sb.exec(['help', 'all'], { json: false }).stdout]
    ];
    const hits = [];
    for (const [where, text] of surfaces) for (const term of terms) if (text.includes(term)) hits.push(`${where}: ${term}`);
    expect(hits).toEqual([]);
  });

  it(
    'AC-H2 every command line of the README quickstart and getting-started runs in document order ' +
      'offline against the tarball; the documented MCP entry starts',
    () => {
      const readme = read('README.md');
      const quick = readme.match(/^##+ [^\n]*quick ?start[^\n]*\n([\s\S]*?)(?=^## )/im)?.[1] || '';
      expect(quick, 'README has a quickstart section').not.toBe('');
      // Getting-started pages form one journey in navigation order (installation, workspace, quickstart, ...).
      const order = rel => Number(read(rel).match(/^\s*order:\s*(\d+)/m)?.[1] ?? 99);
      const pages = files('docs/site/getting-started', /\.md$/).sort((a, b) => order(a) - order(b));
      const journeys = [[['README quickstart', quick]], pages.map(rel => [rel, read(rel)])];
      const failures = [];
      for (const journey of journeys) {
        // One offline sandbox per journey; lines run in document order.
        const sb = box({ name: 'h2', packed: true, init: false });
        let lastPlanRef = null;
        const table = {
          '<skill>': 'demo-skill',
          '<name>': 'demo-skill',
          '<agent>': 'claude-code',
          '<target>': 'claude-code',
          '<workspace>': sb.root,
          '<source>': 'example/demo'
        };
        for (const [where, text] of journey)
          for (const block of codeBlocks(text))
            for (const raw of block.split(/\r?\n/)) {
              const line = raw
                .replace(/^\$\s+/, '')
                .replace(/\s+#\s.*$/, '')
                .trim();
              if (!line.startsWith('pitbox ')) continue;
              // The UI command starts a local server; tests start none (checked by the release gate's UI run instead).
              if (/^pitbox ui(\s|$)/.test(line)) continue;
              if (/[|>]|\$\(/.test(line.replace(/"[^"]*"|'[^']*'|<[\w-]+>/g, ''))) {
                failures.push(`${where}: shell syntax, not runnable as one command: "${line}"`);
                continue;
              }
              let args = line
                .slice(7)
                .match(/"[^"]*"|'[^']*'|\S+/g)
                .map(a => a.replace(/^["']|["']$/g, ''));
              const unknown = args.filter(a => /<[^>]+>/.test(a) && a !== '<plan_ref>' && !(a in table));
              if (unknown.length) {
                failures.push(`${where}: placeholder not in the substitution table: ${unknown.join(' ')} in "${line}"`);
                continue;
              }
              if (args.includes('<plan_ref>') && !lastPlanRef) {
                failures.push(`${where}: <plan_ref> without a preview before it: "${line}"`);
                continue;
              }
              args = args.map(a => (a === '<plan_ref>' ? lastPlanRef : (table[a] ?? a)));
              // GitHub sources (owner/repo or owner/repo/skill) resolve to local mirrors.
              for (const a of args) {
                const m = a.match(/^([a-z0-9-]+)\/([a-z0-9._-]+)(?:\/([a-z0-9-]+))?$/i);
                const url = a.match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)(?:\/tree\/[\w.-]+\/(.+))?$/);
                const [owner, repo, sub] =
                  m && !a.includes('.') ? [m[1], m[2], m[3] && `skills/${m[3]}`] : url ? [url[1], url[2], url[3]] : [];
                if (owner && !fs.existsSync(path.join(sb.mirror, owner, repo))) {
                  const skill = sub ? sub.split('/').pop() : 'demo-skill';
                  sb.githubMirror(`${owner}/${repo}`, { [skill]: { path: sub || `skills/${skill}` } });
                }
              }
              const r = sb.exec(args, { json: false, cwd: sb.project, timeout: 180000 });
              // The plan reference of this preview: its apply line or its JSON field, never any other 64-hex value.
              lastPlanRef = r.text.match(/--expect ([0-9a-f]{64})\b|"plan_ref":\s*"([0-9a-f]{64})"/)?.slice(1).find(Boolean) || lastPlanRef;
              if (r.status !== 0) failures.push(`${where}: ${line} -> exit ${r.status}: ${r.text.trim().split('\n')[0].slice(0, 160)}`);
            }
        sb.cleanup();
      }
      // The manual MCP entry exactly as documented, against an npm-style prefix install of the tarball.
      const prefix = path.join(path.dirname(packedPackage().pkg), 'prefix');
      const nodeModules = path.join(prefix, 'lib', 'node_modules');
      if (!fs.existsSync(path.join(nodeModules, '@pitbox', 'cli'))) {
        fs.mkdirSync(path.join(nodeModules, '@pitbox'), { recursive: true });
        copyTree(packedPackage().pkg, path.join(nodeModules, '@pitbox', 'cli'));
      }
      const docs = [readme, ...files('docs/site', /\.md$/).map(read)].join('\n');
      const entries = [...docs.matchAll(/(?:`npm root -g`, then `|<npm root -g>\/|\$\(npm root -g\)\/)([^`"\s]+mcp-server\.mjs)/g)].map(
        m => m[1]
      );
      if (!entries.length) failures.push('no manual MCP entry documented relative to npm root -g');
      const sb = box({ name: 'h2-mcp' });
      for (const rel of new Set(entries)) {
        const entry = path.join(nodeModules, ...rel.split('/'));
        if (!fs.existsSync(entry)) {
          failures.push(`documented MCP entry ${rel} does not exist in an npm install`);
          continue;
        }
        if (!mcpInstructions({ product: { mcp: entry }, env: sb.env })?.serverInfo)
          failures.push(`documented MCP entry ${rel} does not start`);
      }
      expect(failures).toEqual([]);
    }
  );

  it(
    'AC-H3 the README leads with the three statements, stays under 700 words, adds one Skill to one ' +
      'agent first and names what 0.1.1 does not do',
    () => {
      const readme = read('README.md');
      const words = readme
        .replace(/```[\s\S]*?```/g, '')
        .split(/\s+/)
        .filter(w => /[A-Za-z0-9]/.test(w)).length;
      const problems = [];
      if (words >= 700) problems.push(`README has ${words} words`);
      const lead = readme.slice(0, 1500);
      for (const [statement, pattern] of [
        ['nothing gets lost', /restor|nothing (gets )?lost|backup/i],
        ['binds what is applied', /plan|approv|review/i],
        ['load few, find the rest', /registry|find|search/i]
      ])
        if (!pattern.test(lead)) problems.push(`lead lacks statement: ${statement}`);
      const firstInstall = readme.search(/--install \w/),
        firstPack = readme.search(/\bpack (create|export|publish)\b/i),
        firstSource = readme.search(/pitbox add [\w-]+\/[\w.-]+(\s|$)/);
      if (firstInstall < 0) problems.push('no first run that adds one Skill to one agent');
      if (firstPack >= 0 && firstPack < firstInstall) problems.push('Packs come before the first run');
      if (firstSource >= 0 && firstSource < firstInstall) problems.push('whole-Source install comes before the first run');
      for (const [limit, pattern] of [
        ['no measurement of Skill quality', /not measure|no measurement/i],
        ['no team access', /no team|not.*team/i],
        ['no project list', /no project list|not.*list.*projects/i],
        ['one workspace per machine', /one workspace per machine/i]
      ])
        if (!pattern.test(readme)) problems.push(`limit not named: ${limit}`);
      expect(problems).toEqual([]);
    }
  );

  it('AC-H4 CHANGELOG 0.1.1 lists every --json contract change of the patch', () => {
    const changelog = read('CHANGELOG.md');
    const section = changelog.match(/^##\s*\[?0\.1\.1\]?[^\n]*\n([\s\S]*?)(?=^##\s*\[?\d)/m)?.[1] || '';
    expect(section, 'CHANGELOG has a 0.1.1 section').not.toBe('');
    // Contract tokens in code format, so everyday words ("files", "fully") do not count.
    const tokens = [
      'diverged',
      'workspace-busy',
      'lock-recovery-busy',
      'state',
      'workspace_state',
      'via',
      'owner-confirmation-required',
      'result',
      'coverage',
      'load_estimate',
      'full',
      'file',
      'pitbox inbox',
      'bundle',
      'library',
      'pitbox restore',
      'data.restore'
    ];
    const missing = tokens.filter(
      token => !section.includes('`' + token + '`') && !new RegExp('`[^`]*\\b' + token.replace('.', '\\.') + '\\b[^`]*`').test(section)
    );
    expect(missing).toEqual([]);
  });

  it(
    'AC-H5 README, SECURITY.md, MCP instructions, operator Skill and docs cite trust-model.md, name ' +
      'request mode for queue-only claims and separate local storage, network and agent-host text',
    () => {
      const sb = box({ name: 'h5', init: false });
      const surfaces = [
        ['README.md', read('README.md')],
        ['SECURITY.md', read('SECURITY.md')],
        ['MCP instructions', mcpInstructions(sb).instructions],
        ['operator SKILL.md', read('examples/skills/pitbox/SKILL.md')],
        ['docs/site/index.md', read('docs/site/index.md')]
      ];
      const problems = [];
      for (const [where, text] of surfaces) {
        if (!/trust-model(\.md)?/.test(text)) problems.push(`${where}: does not cite trust-model.md`);
        for (const sentence of text.split(/(?<=[.!?])\s+/))
          if (/agents?\b[^.]{0,60}\bonly\b[^.]{0,40}\b(queue|request)/i.test(sentence) && !/request mode/i.test(sentence))
            problems.push(`${where}: queue-only claim without request mode: ${sentence.slice(0, 120)}`);
      }
      // The public product pages ship in the exported tree (export-allowlist.txt), so they count as docs.
      for (const rel of [...files('docs/site', /\.md$/), ...files('docs/product/public', /\.md$/)]) {
        const text = read(rel);
        // Lines and table cells end a statement, so a match never spans two cells.
        for (const sentence of text.split(/(?<=[.!?])\s+|\n|\s\|\s/))
          if (/agents?\b[^.]{0,60}\bonly\b[^.]{0,40}\b(queue|request)/i.test(sentence) && !/request mode/i.test(sentence))
            problems.push(`${rel}: queue-only claim without request mode`);
      }
      if (!fs.existsSync(path.join(REPO, 'docs', 'site', 'guide', 'trust-model.md')))
        problems.push('docs/site/guide/trust-model.md is missing');
      const security = read('SECURITY.md');
      for (const [part, pattern] of [
        ['local storage', /stored locally|local storage|on this machine/i],
        ['network fetches', /network/i],
        ['text handed to the agent host', /agent host/i]
      ])
        if (!pattern.test(security)) problems.push(`SECURITY.md data statement lacks ${part}`);
      expect(problems).toEqual([]);
    }
  );
});
