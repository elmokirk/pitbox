import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {expect,it,vi} from 'vitest';
import {adoptionSelectionFixture} from './fixtures/adoption-selection.mjs';
import {cli} from './fixtures/isolated-cli.mjs';

it('keeps exactly the reviewed source IDs in the copyable text Next command',()=>{
  const f=adoptionSelectionFixture();
  try{
    f.install('chosen-one');f.install('chosen-two');f.install('left-out');
    const ids=f.run(['adopt','--all','--catalog']).data.units.filter(unit=>unit.name!=='left-out').map(unit=>unit.sources[0].source_id).join(',');
    const preview=spawnSync(process.execPath,[cli,'adopt','--all','--sources',ids,'--strict'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:15000});
    expect(preview.status).toBe(0);
    const next=preview.stdout.split(/\r?\n/).find(line=>line.startsWith('Next: '));
    expect(next).toMatch(new RegExp(`^Next: pitbox adopt --all --sources ${ids} --strict --yes --expect [a-f0-9]{64}$`));
    const receipt=f.run(next.slice('Next: pitbox '.length).split(' '));
    expect(receipt.data).toMatchObject({selected:2,adopted:2,deferred:1});
    expect(fs.existsSync(`${f.root}/skills/in-progress/knowledge/left-out`)).toBe(false);
  }finally{f.cleanup();}
},30000);

it('supplies the same IDs to the adoption-specific Next text before central rendering',async()=>{
  const f=adoptionSelectionFixture();
  try{
    f.install('chosen');
    for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME'])vi.stubEnv(key,f.env[key]);
    vi.resetModules();
    const core=await import('../scripts/lib/cli/core.mjs');
    const confirm=vi.spyOn(core,'previewOrConfirm').mockResolvedValue('preview');
    const ids=f.run(['adopt','--all','--catalog']).data.units[0].sources[0].source_id;
    await (await import('../scripts/commands/adopt.mjs')).adoptAllCommand({all:true,sources:ids,strict:true});
    expect(confirm.mock.calls[0][3].find(line=>line.startsWith('Next: '))).toContain(`--sources ${ids} --strict --yes --expect `);
  }finally{vi.restoreAllMocks();vi.unstubAllEnvs();vi.resetModules();f.cleanup();}
});
