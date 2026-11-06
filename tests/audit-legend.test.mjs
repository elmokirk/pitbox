import {expect,it} from 'vitest';
import {spawnSync} from 'node:child_process';
import {cli,isolatedCli} from './fixtures/isolated-cli.mjs';

it('groups the harness audit summary with standalone tips',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const result=spawnSync(process.execPath,[cli,'harness','audit'],{env:f.env,encoding:'utf8',timeout:30000});
    expect(result.status,result.stderr).toBe(0);
    const expected=[
      'HARNESSES',
      '  claude-code=0',
      '  agents=0',
      '',
      'INSTALLATION STATES',
      '  Not installed yet=2',
      '',
      'LIBRARY CHECKS',
      '  0 bundle(s) checked, 0 violation(s)',
      '',
      'TIP: Use --json for full names and versions.',
      'TIP: Compare differing copies before choosing which version to keep.',
      ''
    ].join('\n');
    expect(result.stdout.slice(result.stdout.indexOf('\nHARNESSES')+1)).toBe(expected);
    expect(result.stdout).not.toContain('\u001b');
    expect(result.stdout).not.toContain('drifted=');
  }finally{f.cleanup();}
});
