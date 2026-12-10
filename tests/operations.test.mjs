import {killTree, pausedPid, prepareUpdate, start, until} from './fixtures/paused-update.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {acquireLock} from '../scripts/lib/concurrency.mjs';
import {operationBusy,operationErrors,operationShouldStop,operationStep,readOperations,requestOperationCancel,startOperation,trackOperation} from '../scripts/lib/operations.mjs';
import {startUi} from '../scripts/lib/ui-launcher.mjs';
import {cli} from './fixtures/isolated-cli.mjs';
import {createScaleFixture} from './fixtures/scale.mjs';

let fixture;
beforeEach(() => { fixture = createScaleFixture(); });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fixture?.cleanup();
});

function mcpOperations(name='registry_status'){
  const [reply]=fixture.mcp([{method:'tools/call',params:{name,arguments:{}}}]);
  return JSON.parse(reply.result.content[0].text);
}

function mcpBusy(){
  const diagnostic=mcpOperations();
  expect(diagnostic).not.toHaveProperty('code');
  expect(diagnostic.notice).toMatchObject({code:'workspace-busy'});
  return diagnostic;
}

const normalizeBusy=({code,message,current_operation})=>({
  code,message:message.replace(/ (?:\d+ (?:sec|min) ago|elapsed unknown)\./,' elapsed.'),current_operation
});
const normalizeMcpBusy=({notice,current_operation})=>normalizeBusy({...notice,current_operation});

const lockFile = () => path.join(fixture.root, 'private/local/ui-actions.lock');
function alive(pid) {
  try {
    process.kill(pid, 0);
    if (process.platform !== 'linux') return true;
    // A container's PID 1 may leave a terminated orphan as a zombie.
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return !stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z ');
  } catch (error) {
    if (['ESRCH', 'ENOENT'].includes(error.code)) return false;
    throw error;
  }
}

it('redacts the busy operation label on MCP and lets agents queue while it runs',async()=>{
  expect(fixture.run(['harness','audit']).ok).toBe(true);
  fs.mkdirSync(path.dirname(lockFile()),{recursive:true});
  const lock=acquireLock(lockFile());
  try{
    await trackOperation(()=>{
      const privatePath=path.join(fixture.root,'registry');
      startOperation(fixture.root,'update --all','Update Skills in '+privatePath,2,{},lock);
      const refused=spawnSync(process.execPath,[cli,'registry','build','--yes','--json'],{cwd:fixture.root,env:fixture.env,encoding:'utf8'});
      expect(refused.status).toBe(1);
      const diagnostic=mcpBusy();
      expect(diagnostic).toMatchObject({operation_running:true,stale:true,snapshot_age:expect.any(Number),skills:expect.any(Array)});
      expect(mcpOperations('drift_report')).toMatchObject({operation_running:true,stale:true,snapshot_age:expect.any(Number),skills:expect.any(Array)});
      const cliDiagnostic=JSON.parse(refused.stdout).errors[0];
      expect(cliDiagnostic.code).toBe('workspace-busy');
      expect(diagnostic.current_operation).toMatchObject({
        ...cliDiagnostic.current_operation,
        label:expect.stringMatching(/^Update Skills in /)
      });
      expect(diagnostic.notice.message).not.toContain(privatePath);
      expect(diagnostic.current_operation.label).not.toContain(privatePath);
      for(const [name,args] of [
        ['lifecycle_request',{skill:'sample-skill',action:'sync'}],
        ['propose_skill',{agent:'fixture-agent',name:'fixture-draft',description:'Fixture draft',files:[{path:'SKILL.md',content:'---\nname: fixture-draft\ndescription: Fixture draft\n---\n# Draft\n'}]}]
      ]){
        const [reply]=fixture.mcp([{method:'tools/call',params:{name,arguments:args}}]);
        expect(JSON.parse(reply.result.content[0].text)).toMatchObject({queued:true});
      }
    })();
  }finally{lock.release();}
});

it('explains unavailable elapsed time and ETA',()=>{
  const diagnostic=operationBusy({id:'fixture',label:'Update Skills',done:0,total:2,source:'cli',started_at:'invalid'});
  expect(diagnostic.message).toBe('Update Skills is running (0/2, time left unknown). Started from the CLI. Elapsed unknown. Pitbox runs one write at a time. (workspace-busy)');
  expect(diagnostic.current_operation.eta_seconds).toBeNull();
});

it('#3 emits JSON-mode progress before update --all completes', async () => {
  const {pause, planRef, env} = prepareUpdate(fixture);
  const running = start(fixture,cli, ['update', '--all', '--yes', '--expect', planRef, '--severity', 'low', '--progress', 'jsonl', '--json'], env);
  let progress;
  try {
    expect(await pausedPid(pause, running)).toBe(running.child.pid);
    await delay(100); // Give the parent time to drain any pipes written before the checkpoint.
    progress = running.stderr();
    const active=fixture.run(['status']).data.current_operation;
    expect(active).toMatchObject({kind:'update --all',done:1,total:2});
    expect(active).not.toHaveProperty('pid');
    expect(active.done_items).toEqual([fixture.updateSkills[0].name]);
    const busy = spawnSync(process.execPath,[cli,'update','--all','--yes','--expect',planRef,'--json'],{cwd:fixture.root,env:fixture.env,encoding:'utf8'});
    const diagnostic=JSON.parse(busy.stdout).errors[0];
    expect(diagnostic).toMatchObject({
      code:'workspace-busy',message:expect.stringMatching(/^Update Skills is running \(1\/2, about .* left\)\. Started from the CLI .* ago\. Pitbox runs one write at a time\. \(workspace-busy\)$/),
      hint:'Run pitbox status to follow it.',current_operation:{id:active.id,label:'Update Skills',done:1,total:2,eta_seconds:active.eta_seconds,source:'cli',started_at:active.started_at}
    });
    const mcpDiagnostic=mcpBusy();
    expect(normalizeMcpBusy(mcpDiagnostic)).toEqual(normalizeBusy(diagnostic));
    expect(mcpDiagnostic.notice.hint).toBe('Call registry_status to follow it.');
    const plain = spawnSync(process.execPath,[cli,'status'],{cwd:fixture.root,env:fixture.env,encoding:'utf8'});
    expect(plain.status).toBe(0);
    expect(plain.stdout).toMatch(/^Running: Update Skills, 1\/2,/);
    expect(plain.stdout).toContain(fixture.updateSkills[0].name);
    const mcp=mcpOperations();
    expect(mcp.current_operation).toMatchObject({id:active.id,current_item:active.current_item});
    expect(mcp.operation_running).toBe(true);
    expect(Array.isArray(mcp.skills)).toBe(true);
    fs.writeFileSync(pause + '.resume', '');
    expect(await running.closed).toBe(0);
    expect(JSON.parse(running.stdout()).data.updated).toBe(2);
    const {last_operation}=fixture.run(['status']).data;
    expect(last_operation).toMatchObject({id:active.id,status:'succeeded',done:2,total:2,receipt:null});
    expect(mcpOperations().last_operation).toEqual(last_operation);
  } finally {
    killTree(running);
    await running.closed;
  }
  expect(JSON.parse(progress.trim().split('\n').at(-1))).toMatchObject({current_operation:{kind:'update --all',status:'running',done:1,total:2}});
}, 180000);

it.skipIf(!fs.existsSync(fileURLToPath(new URL('../ui/.output/server/index.mjs', import.meta.url))) && process.env.npm_lifecycle_event !== 'test:repro:scale')('#6 records the partial batch left by killing the UI server process tree', async () => {
  const entry = fileURLToPath(new URL('../ui/.output/server/index.mjs', import.meta.url));
  expect(fs.existsSync(entry), 'Build the UI with npm --prefix ui run build before running #6').toBe(true);
  const {pause, planRef, env} = prepareUpdate(fixture);
  const before = fixture.updateSkills.map(({dir}) => fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'));
  fixture.run(['registry', 'report']);
  const projection = path.join(fixture.root, 'registry', 'install-status.json');
  const snapshot = fs.readFileSync(projection, 'utf8');
  const running = start(fixture,entry, [], {...env, NITRO_HOST: '127.0.0.1', NITRO_PORT: '0'});
  try {
    const origin = await until(() => running.stdout().match(/http:\/\/127\.0\.0\.1:(\d+)/)?.[0], running);
    expect(new URL(origin).port).not.toBe('4370');
    const pending = fetch(origin + '/api/actions/execute', {
      method: 'POST', headers: {origin, 'content-type': 'application/json'},
      body: JSON.stringify({intent: {kind: 'updateAll'}, plan_ref: planRef})
    }).then(response => ({status: response.status}), error => ({error}));
    const pid = await pausedPid(pause, running);
    expect(alive(pid)).toBe(true);
    const lock=JSON.parse(fs.readFileSync(lockFile(), 'utf8'));
    expect(lock).toMatchObject({pid,command:'update'});
    const operationResponse = await fetch(origin + '/api/operations');
    const active = await operationResponse.json();
    expect(operationResponse.status, active.message).toBe(200);
    expect(active.current_operation).toMatchObject({status:'running',done:1,total:2});
    const refused = await fetch(origin + '/api/actions/execute', {
      method: 'POST', headers: {origin, 'content-type': 'application/json'},
      body: JSON.stringify({intent: {kind: 'updateAll'}, plan_ref: planRef})
    });
    expect(refused.status).toBe(503);
    const {errors:[ui]} = (await refused.json()).data;
    const cliResult = spawnSync(process.execPath,[cli,'update','--all','--yes','--expect',planRef,'--json'],{cwd:fixture.root,env:fixture.env,encoding:'utf8'});
    const {errors:[diagnostic]}=JSON.parse(cliResult.stdout);
    expect(diagnostic).toMatchObject({code:'workspace-busy',current_operation:{source:'ui',done:1,total:2}});
    expect(normalizeBusy(ui)).toEqual(normalizeBusy(diagnostic));
    expect(ui.hint).toBe('Follow it in Operations.');
    expect(normalizeMcpBusy(mcpBusy())).toEqual(normalizeBusy(diagnostic));
    const registry = await fetch(origin + '/api/registry');
    expect(registry.status).toBe(200);
    expect(await registry.json()).toMatchObject({operation_running:true,current_operation:active.current_operation,skills:expect.any(Array)});
    killTree(running);
    await running.closed;
    expect(await pending).toHaveProperty('error');
    await vi.waitFor(() => expect(alive(pid)).toBe(false), {timeout: 5000});
    expect(JSON.parse(fs.readFileSync(lockFile(), 'utf8'))).toEqual(lock);
    for(const key of ['HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME'])vi.stubEnv(key,fixture.env[key]);
    const restarted=await startUi({workspace:fixture.root,packageDir:fileURLToPath(new URL('..',import.meta.url)),noOpen:true,print:()=>{}});
    try{
      expect(fs.existsSync(lockFile())).toBe(false);
      const {current_operation,last_operation}=fixture.run(['status']).data;
      expect(current_operation).toBeNull();
      expect(fixture.run(['registry','report']).ok).toBe(true);
      const plain = spawnSync(process.execPath,[cli,'status'],{cwd:fixture.root,env:fixture.env,encoding:'utf8'});
      expect(plain.stdout).toMatch(/^Last run interrupted: Update Skills stopped at 1\/2\. Done: [a-z0-9-]+\. Next: pitbox update --all --check$/m);
      expect(plain.stdout).toContain('Done: '+fixture.updateSkills[0].name+'.');
      expect(last_operation).toMatchObject({id:active.current_operation.id,status:'interrupted',done:1,total:2,done_items:[fixture.updateSkills[0].name],recovery_command:'pitbox update --all --check',recovery_hint:expect.stringContaining('Completed updates are kept')});
      expect(await fetch(new URL('/api/operations',restarted.url)).then(response=>response.json()))
        .toEqual({current_operation,last_operation});
    }finally{await restarted.stop();}
    const after = fixture.updateSkills.map(({dir}) => fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'));
    expect(after[0]).toContain('Safe fixture instructions.');
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    const entries = fs.readFileSync(path.join(fixture.root, 'registry/operations.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect(entries.filter(entry => entry.command === 'update').map(entry => entry.skill))
      .toEqual([fixture.updateSkills[0].name]);
    expect(fs.readFileSync(projection, 'utf8')).not.toBe(snapshot);

  } finally {
    killTree(running);
    await running.closed;
  }
}, 180000);

it.each([
  {total: 1, code: 0, expected: 'succeeded'},
  {total: 2, code: 0, expected: 'cancelled'},
  {total: 2, code: 1, expected: 'failed'},
  {total: 3, code: 1, expected: 'partial', previous: ['earlier']}
])('reports $expected for a batch of $total items with an exit code of $code', async ({total,code,expected,previous=[]}) => {
  const lock = acquireLock(lockFile());
  await trackOperation(async () => {
    startOperation(fixture.root, 'update --all', 'Update Skills', total, {}, lock);
    const {id} = readOperations(fixture.root).current_operation;
    if(previous.length)operationStep(previous[0],1,previous);
    operationStep('first');
    expect(requestOperationCancel(fixture.root, id)).toBe(true);
    operationStep('first', 1, code ? [] : ['first']);
    expect(operationShouldStop()).toBe(total > 1);
    if(code)operationErrors([{skill:'first',code:'update-failed',message:'The source could not be updated.',hint:'Review the source and retry.'}]);
    if (code) process.exitCode = code;
    expect(fs.existsSync(path.join(fixture.root,'private','local','operations',id+'.cancel'))).toBe(true);
  })().finally(() => { process.exitCode = undefined; });
  const last = readOperations(fixture.root).last_operation;
  expect(fs.existsSync(path.join(fixture.root,'private','local','operations',last.id+'.cancel'))).toBe(false);
  expect(last).toMatchObject({
    status: expected, done: 1+previous.length, total, done_items: code ? previous : ['first'],
    ...(code && {errors:[{skill:'first',code:'update-failed',message:'The source could not be updated.',hint:'Review the source and retry.'}]}),
    ...(expected !== 'succeeded' && {recovery_command: 'pitbox update --all --check'})
  });
});
