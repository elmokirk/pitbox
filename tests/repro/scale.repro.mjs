import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {afterEach, beforeEach, expect, it} from 'vitest';
import {performance} from 'node:perf_hooks';
import {cli, writeSkill} from '../fixtures/isolated-cli.mjs';
import {createScaleFixture, updateOrigin} from '../fixtures/scale.mjs';

const repro=process.env.npm_lifecycle_event==='test:repro:scale';
let fixture;
beforeEach(({task}) => { fixture = createScaleFixture({updateCount:task.name.startsWith('#5')?12:2}); });
afterEach(() => {
  fixture?.cleanup();
});

const readCli = args => spawnSync(process.execPath, [cli, ...args, '--json'], {
  cwd: fixture.root, env: fixture.env, encoding: 'utf8', timeout: 30000, maxBuffer: 64 * 1024 * 1024
});

it('#5 serves registry, search and Skill detail during a confirmed update', async () => {
  expect(readCli(['registry', 'report']).status).toBe(0);
  const {pause, planRef, env} = prepareUpdate();
  const ui = repro ? startUi(fixture.env) : null;
  const running = start(cli, ['update', '--all', '--yes', '--expect', planRef, '--severity', 'low', '--json'], env);
  try {
    expect(await pausedPid(pause, running, {timeout: 90000})).toBe(running.child.pid);
    const {current_operation} = fixture.run(['status']).data;
    expect(current_operation).toMatchObject({kind:'update --all',status:'running',done:1,total:12});
    const name = fixture.updateSkills[0].name;
    for (const args of [['registry', 'report'], ['search', name, '--all'], ['skill-file', name, '--file', 'SKILL.md']]) {
      const started = performance.now();
      const result = spawnSync(process.execPath, [cli, ...args, '--json'], {
        cwd: fixture.root, env: fixture.env, encoding: 'utf8', timeout: 15000
      });
      expect.soft(result.error,args.join(' ')).toBeUndefined();
      if(result.error)continue;
      const output = JSON.parse(result.stdout);
      expect.soft(output, JSON.stringify(output.errors)).toMatchObject({
        ok: true, data: {operation_running: true, current_operation}
      });
      if(args[0]==='search')expect.soft(output.data?.results).toEqual(expect.arrayContaining([expect.objectContaining({name})]));
      if(repro){
        const elapsed=Math.round(performance.now()-started);
        console.log('#5',args[0],elapsed,'ms');
        expect.soft(elapsed,args.join(' ')).toBeLessThanOrEqual(1500);
      }
    }
    for (const [tool, args, expected] of [
      ['registry_search', {query: name}, {ok: true, data:{operation_running: true, current_operation,results:expect.arrayContaining([expect.objectContaining({name})])}}],
      ['skill_detail', {name}, {name, operation_running: true, current_operation}]
    ]) {
      const started = performance.now();
      const [reply] = fixture.mcp([{method: 'tools/call', params: {name: tool, arguments: args}}]);
      expect.soft(JSON.parse(reply.result.content[0].text)).toMatchObject(expected);
      if(repro){
        const elapsed=Math.round(performance.now()-started);
        console.log('#5',tool,elapsed,'ms');
        expect.soft(elapsed,tool).toBeLessThanOrEqual(1500);
      }
    }
    const origin = ui && await uiOrigin(ui);
    const durations = {};
    const readHttp = async (route, query) => {
      const started = performance.now();
      const response = await fetch(origin + route + query);
      const data = await response.json();
      if(data.operation_running)(durations[route] ??= []).push(Math.round(performance.now()-started));
      expect(response.status, JSON.stringify(data)).toBe(200);
      expect(route==='/api/search'?data.results.some(row=>row.name===name):data.name===name).toBe(true);
      return data;
    };
    if (origin) {
      for(let sample=0;sample<5;sample++){
        expect(await readHttp('/api/search', '?q='+name)).toMatchObject({operation_running:true,current_operation});
        expect(await readHttp('/api/skill-detail', '?name='+name)).toMatchObject({operation_running:true,current_operation});
      }
    }
    fs.writeFileSync(pause + '.resume', '');
    if (origin) {
      let advancing=false;
      const deadline=performance.now()+30000;
      while(performance.now()<deadline){
        const data=await readHttp('/api/search','?q='+name);
        if(data.current_operation?.done>1){advancing=true;break;}
        if(!data.operation_running)break;
        await delay(100);
      }
      expect(advancing).toBe(true);
      for(const [route,times] of Object.entries(durations)){
        console.log('#5',route,'busy median',times.toSorted((a,b)=>a-b)[Math.floor(times.length/2)],'ms; max',Math.max(...times),'ms');
        expect.soft(Math.max(...times),route).toBeLessThanOrEqual(1500);
      }
    }
    expect(await running.closed).toBe(0);
  } finally {
    await stopTree(running);
    if(ui)await stopTree(ui);
  }
}, 240000);

function prepareUpdate() {
  const upstream = path.join(fixture.base, 'upstream');
  fs.mkdirSync(upstream);
  const git = (...args) => execFileSync('git', args, {
    cwd: upstream, env: fixture.env, encoding: 'utf8', timeout: 15000, windowsHide: true
  });
  git('init', '-q');
  for (const {name} of fixture.updateSkills) writeSkill(path.join(upstream, name), name);
  const {name, dir} = fixture.inboxUpstream;
  fs.cpSync(dir, path.join(upstream, name), {recursive: true});
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Fixture source');
  Object.assign(fixture.env, {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(upstream).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: updateOrigin, GIT_ALLOW_PROTOCOL: 'file'
  });
  const plan = fixture.run(['update', '--all', '--check', '--severity', 'low']);
  expect(plan.plan.filter(row => row.changed).map(row => row.target))
    .toEqual(fixture.updateSkills.map(skill => skill.name));
  expect(plan.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
  const pause = path.join(fixture.base, 'paused');
  const preload = new URL('./pause-update.mjs', import.meta.url).href;
  return {
    pause, planRef: plan.data.plan_ref,
    env: {...fixture.env, TMP: fixture.base, TEMP: fixture.base, TMPDIR: fixture.base,
      NODE_OPTIONS: `${fixture.env.NODE_OPTIONS} --import=${preload}`,
      PITBOX_REPRO_PAUSE: pause}
  };
}

function pausedPid(pause, running, options) {
  return until(() => fs.existsSync(pause) && Number(fs.readFileSync(pause, 'utf8')), running, {
    timeout: 120000, ...options
  });
}

function start(entry, args, env) {
  const child = spawn(process.execPath, [entry, ...args], {
    cwd: fixture.root, env, detached: process.platform !== 'win32', windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  return {child, closed, stdout: () => stdout, stderr: () => stderr};
}

async function until(read, running, {allowExit = false, timeout = 35000} = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline && running.child.exitCode === null && running.child.signalCode === null) {
    const result = read();
    if (result) return result;
    await delay(50);
  }
  if (allowExit && (running.child.exitCode !== null || running.child.signalCode !== null)) {
    await running.closed;
    return undefined;
  }
  throw new Error(`Process did not reach the checkpoint. ${running.stdout()} ${running.stderr()}`);
}

function killTree({child}) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true, timeout: 10000});
    } else process.kill(-child.pid, 'SIGKILL');
  } catch (error) {
    return error;
  }
}

async function stopTree(running) {
  const error = killTree(running);
  if (error) console.warn('Could not stop the repro process tree:', error.message);
  else await running.closed.catch(error => console.warn('Repro process did not close cleanly:', error.message));
}

function startUi(env) {
  const entry = fileURLToPath(new URL('../../ui/.output/server/index.mjs', import.meta.url));
  expect(fs.existsSync(entry), 'Build the UI with npm --prefix ui run build before running the UI repros').toBe(true);
  const serverEnv = {...env, NITRO_HOST: '127.0.0.1', NITRO_PORT: '0'};
  for (const key of ['NITRO_UNIX_SOCKET', 'NITRO_SSL_CERT', 'NITRO_SSL_KEY', 'NITRO_APP_BASE_URL', 'NUXT_APP_BASE_URL']) {
    delete serverEnv[key];
  }
  return start(entry, [], serverEnv);
}

async function uiOrigin(running) {
  const origin = await until(() => running.stdout().match(/http:\/\/127\.0\.0\.1:(\d+)/)?.[0], running);
  expect(new URL(origin).port).not.toBe('4370');
  return origin;
}
