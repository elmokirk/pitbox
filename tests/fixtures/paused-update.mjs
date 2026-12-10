import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {expect} from 'vitest';
import {cli, writeSkill} from './isolated-cli.mjs';
import {updateOrigin} from './scale.mjs';
import {readOperations, requestOperationCancel} from '../../scripts/lib/operations.mjs';

export function prepareUpdate(fixture) {
  const upstream = path.join(fixture.base, 'upstream');
  fs.mkdirSync(upstream);
  const git = (...args) => execFileSync('git', args, {
    cwd: upstream, env: fixture.env, encoding: 'utf8', timeout: 15000, windowsHide: true
  });
  git('init', '-q');
  for (const {name} of fixture.updateSkills) writeSkill(path.join(upstream, name), name);
  const unchanged=fixture.inboxUpstream;
  fs.cpSync(unchanged.dir,path.join(upstream,unchanged.name),{recursive:true});
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Fixture source');
  Object.assign(fixture.env, {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(upstream).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: updateOrigin, GIT_ALLOW_PROTOCOL: 'file'
  });
  const plan = fixture.run(['update', '--all', '--check', '--severity', 'low']);
  expect(plan.plan.filter(row => row.changed)).toHaveLength(2);
  expect(plan.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
  const pause = path.join(fixture.base, 'paused');
  const preload = new URL('../repro/pause-update.mjs', import.meta.url).href;
  return {
    pause, planRef: plan.data.plan_ref,
    env: {...fixture.env, TMP: fixture.base, TEMP: fixture.base, TMPDIR: fixture.base,
      NODE_OPTIONS: `${fixture.env.NODE_OPTIONS} --import=${preload}`, PITBOX_REPRO_PAUSE: pause}
  };
}

export function start(fixture, entry, args, env) {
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

export async function until(read, running) {
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline && running.child.exitCode === null && running.child.signalCode === null) {
    const result = read();
    if (result) return result;
    await delay(50);
  }
  throw new Error(`Process did not reach the checkpoint. ${running.stdout()} ${running.stderr()}`);
}

export function killTree({child}) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true, timeout: 10000});
  } else process.kill(-child.pid, 'SIGKILL');
}

export function pausedPid(pause, running) {
  return until(() => fs.existsSync(pause) && Number(fs.readFileSync(pause, 'utf8')), running);
}

export async function cancelPausedUpdate(fixture) {
  const {pause, planRef, env} = prepareUpdate(fixture);
  const files = fixture.updateSkills.map(({dir}) => path.join(dir,'SKILL.md'));
  const before = files.map(file => fs.readFileSync(file,'utf8'));
  const running = start(fixture, cli, ['update','--all','--yes','--expect',planRef,'--json'], {...env, PITBOX_REPRO_PAUSE_AT_CHECKPOINT:'1'});
  try {
    await pausedPid(pause,running);
    const {id} = readOperations(fixture.root).current_operation;
    expect(requestOperationCancel(fixture.root,id)).toBe(true);
    fs.writeFileSync(pause+'.resume','');
    await running.closed;
    expect(running.child.exitCode,running.stderr()).toBe(1);
    expect(JSON.parse(running.stdout())).toMatchObject({ok:false,data:{
      cancelled:true,items:expect.arrayContaining([{skill:fixture.updateSkills[1].name,status:'not-run'}])
    }});
    const applied=fs.readFileSync(files[0],'utf8');
    expect(applied).not.toBe(before[0]);
    expect(applied).toContain('Safe fixture instructions.');
    expect(fs.readFileSync(files[1],'utf8')).toBe(before[1]);
    expect(fs.existsSync(path.join(fixture.root,'private','local','operations',id+'.cancel'))).toBe(false);
    expect(readOperations(fixture.root).last_operation).toMatchObject({
      id, status:'cancelled', done:1, total:2, done_items:[fixture.updateSkills[0].name],
      remaining_items:[fixture.updateSkills[1].name], recovery_command:'pitbox update --all --check'
    });
  } finally {
    killTree(running);
    await running.closed;
  }
}
