// Launch documentation. New public pages, llms.txt, and the regenerated
// public roadmap; every claim must match what ships.
import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const repo=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(repo,file),'utf8');

it('D4 gives the public Pitbox marketplace in the agent connection guide',()=>{
  const guide=read('docs/site/how-to/connect-agents.md');
  expect(guide).toContain('/plugin marketplace add elmokirk/pitbox');
  expect(guide).not.toContain('/plugin marketplace add <owner>/pitbox');
});

const PAGES=[
  ['how-to/release-to-npm.md',['First publication','bootstrap=true']],
  ['guide/why-pitbox.md',['npx skills']],
  ['how-to/install-with-an-agent.md',['--yes','./agent-setup.md']],
  ['how-to/connect-remote-agents.md',['me@my-pc','host.docker.internal','PITBOX_ROOT']],
  ['how-to/new-machine.md',['npm i -g @pitbox/cli','git clone','sync-all']],
  ['how-to/uninstall.md',['pitbox deactivate','npm rm --global @pitbox/cli']]
];

it('ships the launch pages with frontmatter, an index link and three related links',()=>{
  const index=read('docs/site/index.md');
  // Audience guidance is qualified; it does not prescribe a minimum agent count.
  expect(read('docs/site/guide/why-pitbox.md')).toMatch(/one agent[^\n]*may be (?:enough|sufficient)/i);
  for(const [page,phrases] of PAGES){
    const text=read(`docs/site/${page}`);
    expect(text,page).toMatch(/^---\r?\n[\s\S]*?title: .+[\s\S]*?description: .+[\s\S]*?navigation:\r?\n\s*group: .+\r?\n\s*order: \d+/);
    if(page!=='how-to/install-with-an-agent.md')expect(index,`${page} must be linked from the docs index`).toContain(`(${page})`);
    // The README stays under 700 words (plan 0.1.1 AC-H3): it links the comparison guide and agent setup; the index links the rest.
    if(['guide/why-pitbox.md','how-to/install-with-an-agent.md'].includes(page)){
      const entry = page === 'how-to/install-with-an-agent.md' ? 'how-to/agent-setup.md' : page;
      expect(read('README.md'),`${entry} must be linked from the README`).toContain(`(docs/site/${entry})`);
    }
    expect([...text.matchAll(/\]\((?:\.\.?\/)?[^)#]+\.md\)/g)].length,`${page} needs three or more page links`).toBeGreaterThanOrEqual(3);
    for(const phrase of phrases)expect(text,`${page}: missing "${phrase}"`).toContain(phrase);
  }
});

it('keeps the remote agent setup generic and the agent install prompt guarded',()=>{
  const remote=read('docs/site/how-to/connect-remote-agents.md');
  expect(remote).not.toMatch(/[A-Za-z]:[\\/]+Users[\\/]+|\/(?:Users|home)\/[^<]/);
  const agent=read('docs/site/how-to/agent-setup.md');
  expect(agent).toContain('--yes');
  expect(agent).toContain('approval');
  expect(read('docs/site/how-to/install-with-an-agent.md')).toContain('(./agent-setup.md)');
});

it('points llms.txt only at files that exist',()=>{
  const llms=read('llms.txt');
  expect(llms).toContain('AGENTS.md');
  for(const target of ['docs/site/getting-started/quickstart.md','docs/site/reference/mcp-tools.md','docs/site/reference/json-contract.md'])
    expect(llms,`llms.txt must point at ${target}`).toContain(target);
  for(const [,link] of llms.matchAll(/\]\(([^)]+)\)/g))
    expect(fs.existsSync(path.join(repo,link)),`llms.txt broken link ${link}`).toBe(true);
});

const requiredRoadmapFeatures = {
  'Now (v0.1)': ['Source provenance'],
  Next: ['Skill Switch column', 'Source update badge', 'Faster loading', 'Prefix projection'],
  Later: [
    'Pi and Grok Build Connect', 'Project inventory', 'Settings UI', 'Skill selection benchmark',
    'Suggestion pilot', 'Usage tracking', 'Verified host-side opt-out'
  ],
  Exploring: ['Shared agent definitions', 'MCP configuration sync', 'Skill Lab']
};

function assertRoadmapTable(roadmap) {
  const table = roadmap.match(/^\| Lane \| Feature \| Problem it addresses \|\r?\n\|---\|---\|---\|\r?\n([\s\S]*?)\r?\n\r?\nNot planned:/m)?.[1] ?? '';
  const featuresByLane = new Map(Object.keys(requiredRoadmapFeatures).map(lane => [lane, []]));
  for (const row of table.split(/\r?\n/)) {
    const [, lane, title, problem] = row.match(/^\| (Now \(v0\.1\)|Next|Later|Exploring) \| ([^|]+) \| ([^|]+) \|$/) ?? [];
    expect(lane && title.trim() && problem.trim(), 'Malformed roadmap row: ' + row).toBeTruthy();
    featuresByLane.get(lane).push(title);
  }
  for (const [lane, titles] of Object.entries(requiredRoadmapFeatures)) {
    expect(featuresByLane.get(lane), 'Required roadmap features in ' + lane).toEqual(expect.arrayContaining(titles));
  }
}

it.each([
  ['moves provenance to Next', text => text.replace('| Now (v0.1) | Source provenance |', '| Next | Source provenance |'), /features in Now/],
  ['drops a required Later feature', text => text.replace(/^\| Later \| Usage tracking \|.*\n/m, ''), /features in Later/],
  ['replaces Exploring with arbitrary content', text => text.replace(/^\| Exploring \| .*$/gm, '| Exploring | Other ideas | Read more. |'), /features in Exploring/],
  ['blanks one problem', text => text.replace(/^(\| Next \| Faster loading \| ).*$/m, '$1  |'), /Malformed roadmap row/],
  ['blanks one title', text => text.replace('| Now (v0.1) | Pack export |', '| Now (v0.1) |   |'), /Malformed roadmap row/]
])('rejects a roadmap variant that %s', (_label, mutate, error) => {
  const roadmap = read('docs/site/roadmap.md');
  const variant = mutate(roadmap);
  expect(variant).not.toBe(roadmap);
  expect(() => assertRoadmapTable(variant)).toThrow(error);
});

it('regenerates the public roadmap without owner-internal notes or promised dates',()=>{
  const roadmap=read('docs/site/roadmap.md');
  assertRoadmapTable(roadmap);
  expect(roadmap).toMatch(/^Not planned: \S[^\r\n]*$/m);
  expect(roadmap).toContain('No delivery dates are promised');
  for(const internal of ['owner decision','bet and exit','maintenance budget','pipeline','ticket'])
    expect(roadmap).not.toMatch(new RegExp(internal,'i'));
  expect(roadmap).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
  expect(read('docs/site/index.md')).toContain('(roadmap.md)');
  expect(roadmap).not.toContain('Only the new lines');
});

it('links the existing scan and Pack guides from the docs index',()=>{
  for(const page of ['guide/security-scan.md','how-to/publish-a-pack.md'])
    expect(read('docs/site/index.md')).toContain(`(${page})`);
});

it('lists the complete maintainer pre-release checklist',()=>{
  const text=read('docs/site/how-to/release-to-npm.md');
  for(const phrase of ['PITBOX_QA_DENY_FILE','npm run test:export','Linux, macOS and Windows','demo GIF','social preview','package.json'])expect(text).toContain(phrase);
});

it('keeps launch instructions accurate about SSH, sync resume and uninstall cleanup',()=>{
  const readme=read('README.md');
  expect(readme).not.toContain('v0.1 has no remote or team access');
  expect(readme).not.toContain('gives you a way to measure the third');
  expect(read('docs/site/index.md')).toContain('(how-to/connect-remote-agents.md)');
  expect(read('docs/site/how-to/connect-remote-agents.md')).toContain('SSH access grants the permissions of that PC user');
  expect(read('docs/site/how-to/new-machine.md')).toContain('sync-all --resume <run_id> --yes');
  expect(read('docs/site/how-to/uninstall.md')).toContain('--require-plan --expect PLAN_REF --yes --json');
  expect(read('docs/site/how-to/uninstall.md')).toContain('config backups');
});

it('R2.12 calls harness coverage contract-tested',()=>{
  expect(read('docs/site/index.md')).toContain('Five contract-tested global destinations');
});

it('R2.13 explains how to recreate machine-local state',()=>{
  const text=read('docs/site/how-to/new-machine.md');
  for(const phrase of ['registry/pitbox.settings.json','registry/packs.yaml','registry/scan-state.json','pitbox settings set','pitbox pack create','pitbox scan --all','do not travel with git clone'])expect(text).toContain(phrase);
});

it('R2.14 uses the global acceptance timeout without overrides',()=>{
  expect(read('tests/cli-acceptance.test.mjs')).not.toMatch(/\},\s*20000\)/);
  expect(read('vitest.config.mjs')).toContain('testTimeout: 30000');
});

it('R2.16 gives PowerShell equivalents for environment and deletion',()=>{
  expect(read('docs/site/how-to/new-machine.md')).toContain('$env:PITBOX_ROOT =');
  expect(read('docs/site/how-to/uninstall.md')).toContain('Remove-Item -LiteralPath');
});

it('R2.17 documents the public command, UI scope and pinned installer leftovers',()=>{
  const agents=fs.existsSync(path.join(repo,'docs/product/public/AGENTS.md'))?'docs/product/public/AGENTS.md':'AGENTS.md';
  expect(read(agents)).not.toContain('alias `pitbox`');
  expect(JSON.parse(read('package.json')).scripts.typecheck).toBeUndefined();
  expect(read('SECURITY.md').split('Out of scope:')[0]).toContain('`pitbox ui` loopback server');
  const source=read('node_modules/skills/dist/_chunks/global.mjs'),docs=read('docs/site/how-to/uninstall.md');
  const pin=JSON.parse(read('package.json')).devDependencies.skills;
  expect(JSON.parse(read('node_modules/skills/package.json')).version).toBe(pin);
  for(const phrase of ['const AGENTS_DIR = ".agents"','const LOCK_FILE = ".skill-lock.json"','XDG_STATE_HOME',
    'delete lock.skills[skillName]','await writeLockFile(lockPath, lock)'])expect(source).toContain(phrase);
  expect(read('docs/site/how-to/installer-updates.md')).toContain(`\`skills@${pin}\``);
  expect(docs).toContain(`pinned \`skills@${pin}\` installer`);
  for(const phrase of ['~/.agents/.skill-lock.json','XDG_STATE_HOME','Pitbox deactivation does not edit this upstream lockfile',
    'Do not delete ~/.agents wholesale'])expect(docs).toContain(phrase);
});

it('R3.3 direct publishing prerequisites',()=>{
  const text=read('docs/site/how-to/release-to-npm.md');
  for(const phrase of ['Allow direct','npm publish','staged publishing','GitHub Discussions','private vulnerability reporting'])expect(text).toContain(phrase);
});

it('R3.6 complete contributor setup',()=>{
  const text=read('CONTRIBUTING.md');
  expect(text.indexOf('npm ci --prefix ui')).toBeGreaterThan(text.indexOf('npm ci'));
  expect(text).toContain('UI checks run on Node 22');
  for(const command of ['lint','typecheck','test','build'])expect(text).toContain(`npm run ${command} --prefix ui`);
});

it('R3.9 interactive uninstall first',()=>{
  const text=read('docs/site/how-to/uninstall.md');
  expect(text).toMatch(/pitbox status\r?\npitbox deactivate <name>\r?\n```/);
  expect(text.indexOf('pitbox deactivate <name>\n')).toBeLessThan(text.indexOf('--require-plan'));
  expect(text).toContain('For scripts and agents');
  expect(text).toContain('pitbox deactivate <name> --require-plan --expect PLAN_REF --yes --json');
});

it('R3.10 useful infrastructure references',()=>{
  const text=read('docs/site/capabilities.md');
  expect(text).toContain('| Installer | npm global install |');
  expect(text).not.toMatch(/\| (Status|Performance) \|\r?$/m);
});

it('R3.12 current bundle API description',()=>{
  const text=read('tests/skill-files.test.mjs');
  expect(text).not.toContain('local UI is not part of the v0.1 product export');
  expect(text).toContain("('local bundle API',");
});



it('rechecks trusted publishing immediately before the tag and explains 403',()=>{
  const text=read('docs/site/how-to/release-to-npm.md');
  const step=text.match(/^3\. (.+)$/m)?.[1];
  for(const phrase of ['create or re-check','right before pushing the release tag','expire'])expect(step).toContain(phrase);
  expect(text).toMatch(/403[^\n]*re-check the trusted-publisher configuration/);
});

it('records the UI audit disposition and requires a fresh release check',()=>{
  const text=read('docs/site/how-to/release-to-npm.md');
  for(const phrase of ['npm audit --omit=dev','deepmerge','GHSA-gcqx-w48m-w2h4','@rollup/plugin-node-resolve','module-identity guard','ui/.output','before each release'])expect(text).toContain(phrase);
});

it('gives the first publication one ordered runbook with separate owner milestones',()=>{
  const text=read('docs/site/how-to/release-to-npm.md');
  const runbook=text.split('## First publication\n')[1]?.split('\n## ')[0]||'';
  const steps=[...runbook.matchAll(/^\d+\. (.+)$/gm)].map(([,step])=>step);
  expect(steps).toHaveLength(8);
  for(const [index,phrases] of [
    ['owner approval','public product repository','fresh Git history'],
    ['both environments','NPM_BOOTSTRAP_TOKEN','npm identity'],
    ['Pre-release checklist','owner approval','v0.1.0','only prepares'],
    ['owner authorization','bootstrap dispatch','new candidate'],
    ['this dispatch','manifest','hashes','product commit','tests','approve','npm-release'],
    ['registry','tarball','provenance','fresh installation','stop'],
    ['Revoke','remove','secret'],
    ['trusted publisher','later version','Never republish v0.1.0']
  ].entries())for(const phrase of phrases)expect(steps[index],`step ${index+1}`).toContain(phrase);
  expect(runbook).toContain('gh workflow run release.yml --repo elmokirk/pitbox --ref v0.1.0 -f bootstrap=true');
});

it('checks registry state before replacing an expired or partial-rerun candidate',()=>{
  const text=read('docs/site/how-to/release-to-npm.md').split('## Troubleshooting\n')[1];
  const recovery=text?.split('\n').find(line=>line.startsWith('- Artifact expired or partial rerun rejected:'))||'';
  for(const phrase of ['7-day retention','Re-run failed jobs','attempt','inspect registry state first','Only if the version is confirmed unpublished','Re-run all jobs','new dispatch','fresh candidate','fresh owner approval'])expect(recovery).toContain(phrase);
  expect(recovery.indexOf('inspect registry state first')).toBeLessThan(recovery.indexOf('Only if'));
  expect(recovery.indexOf('Only if')).toBeLessThan(recovery.indexOf('Re-run all jobs'));
  expect(recovery).toContain('Never blindly retry publication');
});
