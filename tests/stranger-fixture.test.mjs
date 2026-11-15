import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir,removeTemps,runCli} from './fixtures/stranger.mjs';

afterEach(removeTemps);

describe('stranger subprocess isolation',()=>{
  it('rebases inherited harness paths and removes the inherited workspace root',()=>{
    const inherited=tempDir(),home=tempDir(),cwd=tempDir();
    const probe=path.join(cwd,'probe.mjs');
    fs.writeFileSync(probe,"console.log(JSON.stringify(Object.fromEntries(['HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME','PITBOX_ROOT','GIT_CONFIG_NOSYSTEM'].map(key=>[key,process.env[key]]))))");
    const baseEnv={...process.env,HOME:inherited,USERPROFILE:inherited,PITBOX_ROOT:inherited,
      CLAUDE_CONFIG_DIR:path.join(inherited,'.claude'),XDG_CONFIG_HOME:path.join(inherited,'.config'),GIT_CONFIG_NOSYSTEM:'1'};
    const before={...baseEnv};
    const result=runCli(probe,cwd,[],home,baseEnv);
    expect(result.status,result.stdout+result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({HOME:home,USERPROFILE:home,
      CLAUDE_CONFIG_DIR:path.join(home,'.claude'),XDG_CONFIG_HOME:path.join(home,'.config'),GIT_CONFIG_NOSYSTEM:'1'});
    expect(baseEnv).toEqual(before);
  });
});
