import {describe,expect,it} from 'vitest';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const read=relative=>fs.readFileSync(new URL('../'+relative,import.meta.url),'utf8');
describe('security scan documentation',()=>{
  it('explains preview findings and hand-edit warnings when adding your own Skills',()=>{
    // The concise Quickstart uses prose instead of a second recap list.
    const quickstart=read('README.md').split('## Next: add your own Skills\n')[1].split('\n## ')[0];
    expect(quickstart).toContain('Scan findings appear in the preview.');
    expect(quickstart).toContain('After reviewing a hand edit, `pitbox scan <skill>` clears its changed-content warning');
    expect(quickstart).toContain('it does not approve the edit for you');
  });

  it('distinguishes scan strict help from sync strict help',()=>{
    const help=command=>spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url)),command,'--help'],{cwd:fileURLToPath(new URL('..',import.meta.url)),encoding:'utf8'});
    const scan=help('scan'),sync=help('sync');
    expect(scan.stdout.replace(/\s+/g,' ')).toContain('[--severity high|medium|low] [--sort severity|name|path]');
    for(const [group,sub] of [['harness','sync'],['library','install'],['pack','export']])expect(help(group).stdout).toContain(`${group} ${sub} only: Scan output:`);
    expect(scan.status).toBe(0);expect(sync.status).toBe(0);
    expect(scan.stdout.replace(/\s+/g,' ')).toMatch(/--strict blocks high findings.*records no hashes/);
    expect(scan.stdout).not.toContain('stale scan receipts before sync');
    expect(sync.stdout.replace(/\s+/g,' ')).toContain('warns on missing or changed scan hashes. --strict blocks');
  });

  it('explains private receipt limits and rescanning after cloning',()=>{
    const troubleshoot=read('docs/site/how-to/troubleshoot.md'),guide=read('docs/site/guide/security-scan.md');
    expect(troubleshoot).not.toContain('A recorded hash proves which bytes were scanned');
    expect(troubleshoot).toMatch(/local convenience marker.*private file.*not tamper evidence/);
    expect(troubleshoot).toMatch(/sync rescans.*high findings/);
    expect(guide).toMatch(/gitignored.*new machine.*pitbox scan --all/);
  });
});

it('renders strict alternatives without a backslash outside tables',()=>{
  const commands=fs.readFileSync(new URL('../docs/site/reference/commands.md',import.meta.url),'utf8');
  for(const line of commands.split('\n').filter(line=>!line.trimStart().startsWith('|'))){
    expect(line).not.toContain('--strict\\|--no-strict');
  }
});
