import {afterAll,beforeAll,describe,it,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
let workspaceRoot;
beforeAll(()=>{workspaceRoot=createWorkspaceFixture();});
afterAll(()=>{if(workspaceRoot)fs.rmSync(workspaceRoot,{recursive:true,force:true});});
function spawn(args,input){
  return spawnSync(process.execPath,args,{encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024,input,
    env:{...process.env,PITBOX_ROOT:workspaceRoot,HOME:workspaceRoot,USERPROFILE:workspaceRoot,
      CLAUDE_CONFIG_DIR:path.join(workspaceRoot,'.claude'),XDG_CONFIG_HOME:path.join(workspaceRoot,'.config')}});
}
function run(...args){return spawn([cli,...args]);}
function json(result){
  expect(result.error).toBeUndefined();
  expect(result.status,result.stderr).toBe(0);
  expect(result.stderr).toBe('');
  const output=JSON.parse(result.stdout);
  expect(output.ok).toBe(true);
  expect(output.errors).toEqual([]);
  expect(output.actions).toEqual([]);
  return output;
}
function reject(result,message,jsonMode=true){
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  if(jsonMode){
    const output=JSON.parse(result.stdout);
    expect(output.ok).toBe(false);
    expect(output.errors[0].message).toContain(message);
    expect(result.stderr).toBe('');
  }else{
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(message);
  }
}
function provenance(...args){return json(run('provenance','set','sample-skill',...args,'--json')).plan[0].fields;}

describe('CLI value parsing',()=>{
  it('gives inline and separate URL values the same preview and plan reference',()=>{
    const value='https://example.com/repo';
    const inline=json(run('provenance','set','sample-skill',`--url=${value}`,'--json'));
    const separate=json(run('provenance','set','sample-skill','--url',value,'--json'));
    expect(inline.plan[0].fields).toEqual({url:value});
    expect(inline.plan).toEqual(separate.plan);
    expect(inline.data.plan_ref).toBe(separate.data.plan_ref);
  });
  it('preserves every equals sign in an inline query-string URL',()=>{
    const value='https://example.com/repo?ref=abc&x=y=z';
    expect(provenance(`--url=${value}`)).toEqual({url:value});
    expect(provenance('--url',value)).toEqual({url:value});
  });
  it('preserves spaces, apostrophes and non-ASCII characters in both value forms',()=>{
    const value="Ada's review: Grüße 日本語";
    expect(provenance(`--ref=${value}`)).toEqual({ref:value});
    expect(provenance('--ref',value)).toEqual({ref:value});
  });
  it('preserves an inline custom key=value pair with additional equals signs',()=>{
    expect(provenance('--custom=theme=dark=wide')).toEqual({custom:'theme=dark=wide'});
  });
  it.each([['--url='],['--url','']])('rejects an empty URL value: %j',(...args)=>{
    reject(run('provenance','set','sample-skill',...args,'--json'),'--url requires a value.');
  });
  it.each([['--description='],['--description','']])('allows an empty Pack description: %j',(...args)=>{
    const output=json(run('pack','create','parsed-pack','--members','sample-skill',...args,'--json'));
    expect(output.plan[0].pack).toEqual({name:'parsed-pack',members:['sample-skill'],description:''});
  });
  it.each([['--url=--value'],['--url','--value']])('rejects a value starting with two hyphens: %j',(...args)=>{
    reject(run('provenance','set','sample-skill',...args,'--json'),'--url requires a value.');
  });
  it('rejects a value option at the very end of argv',()=>{
    reject(run('provenance','set','sample-skill','--json','--url'),'--url requires a value.');
  });
});

describe('CLI switches and aliases',()=>{
  it.each(['true','false',''])('rejects an inline boolean value %j',value=>{
    reject(run('status',`--help=${value}`,'--json'),'--help is a switch; omit the value.');
  });
  it.each(['-h','-H'])('sets command help through %s',alias=>{
    const actual=json(run('status',alias,'--json'));
    const expected=json(run('status','--help','--json'));
    expect(actual.data).toEqual(expected.data);
    expect(actual.command).toBe(expected.command);
  });
  it.each(['add','ingest-from'])('maps -s to --skill for %s',command=>{
    const source=path.join(workspaceRoot,'skills','active','meta');
    const preview=alias=>json(run(command,source,alias,'sample-helper','--rename','parsed-example','--json'));
    const short=preview('-s'),long=preview('--skill');
    expect(short.plan.filter(item=>item.type==='stage')).toEqual([
      expect.objectContaining({target:'parsed-example'})
    ]);
    expect(short.plan).toEqual(long.plan);
    expect(short.data.plan_ref).toBe(long.data.plan_ref);
    for(const alias of ['-s','--skill'])reject(run(command,source,alias,'NOT_VALID','--json'),'--skill requires a valid Skill name');
  });
  it('keeps -s positional on other commands',()=>{
    expect(json(run('search','sample','-s','--json')).data.query).toBe('sample -s');
    expect(json(run('search','-s','sample','--json')).data.query).toBe('-s sample');
  });
});

describe('CLI rejection',()=>{
  it.each([false,true])('rejects unknown options with json=%s',jsonMode=>{
    reject(run('status','--unknown-option',...(jsonMode?['--json']:[])),'Unknown option --unknown-option.',jsonMode);
  });
  it.each(['sync','status'])('rejects recognized options unsupported by %s',command=>{
    reject(run(command,'--url','https://example.com','--json'),`--url is not supported by ${command}.`);
  });
  it('rejects an unknown command',()=>{
    reject(run('unknown-command','--json'),'Unknown command. Run pitbox help.');
  });
});

describe('CLI limits and positional robustness',()=>{
  it('preserves a 100 KB option value through the real CLI',()=>{
    const value=`https://example.com/?value=${'x'.repeat(100*1024)}&ref=abc`;
    // Feed argv over stdin to bypass Windows command-line length limits. The
    // unmodified CLI still performs all parsing, routing and JSON rendering.
    const launcher=`import {pathToFileURL} from 'node:url';
      let input='';for await(const chunk of process.stdin)input+=chunk;
      const cli=process.argv[1];process.argv=[process.execPath,cli,...JSON.parse(input)];
      await import(pathToFileURL(cli).href);`;
    const result=spawn(['--input-type=module','-e',launcher,cli],JSON.stringify([
      'provenance','set','sample-skill',`--url=${value}`,'--json'
    ]));
    expect(json(result).plan[0].fields).toEqual({url:value});
  });
  it('handles 1000 repeated value options with the last value winning',()=>{
    const values=Array.from({length:1000},(_,i)=>`--ref=value-${i}`);
    expect(provenance(...values)).toEqual({ref:'value-999'});
  });
  it('uses the last repeated value across inline and separate forms',()=>{
    expect(provenance('--ref=first','--ref','second')).toEqual({ref:'second'});
    expect(provenance('--ref','first','--ref=second')).toEqual({ref:'second'});
  });
  it('handles 1000 repeated boolean switches',()=>{
    expect(json(run('search','sample',...Array(1000).fill('--all'),'--json')).data.query).toBe('sample');
  });
  it('keeps positionals consistent before, between and after options',()=>{
    const arrangements=[['--k','1','sample','skill'],['sample','--k=1','skill'],['sample','skill','--k','1']];
    const outputs=arrangements.map(args=>json(run('search',...args,'--json')).data);
    expect(outputs[0].query).toBe('sample skill');
    expect(outputs[0].k).toBe(1);
    expect(outputs[0].results).toHaveLength(1);
    expect(outputs[1]).toEqual(outputs[0]);
    expect(outputs[2]).toEqual(outputs[0]);
  });
  it.each(['-42','-'])('treats %s as a positional argument',token=>{
    expect(json(run('search','sample',token,'--json')).data.query).toBe(`sample ${token}`);
  });
});
