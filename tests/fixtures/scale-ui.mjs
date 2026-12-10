import fs from 'node:fs';
import {execFileSync, spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {expect} from 'vitest';

function start(entry, args, env, cwd) {
  const child = spawn(process.execPath, [entry, ...args], {
    cwd, env, detached: process.platform !== 'win32', windowsHide: true,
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

export async function stopTree(running) {
  const error = killTree(running);
  if (error) console.warn('Could not stop the repro process tree:', error.message);
  else await running.closed.catch(error => console.warn('Repro process did not close cleanly:', error.message));
}

export function startUi(env, cwd) {
  const entry = fileURLToPath(new URL('../../ui/.output/server/index.mjs', import.meta.url));
  expect(fs.existsSync(entry), 'Build the UI with npm --prefix ui run build before running the UI repros').toBe(true);
  const serverEnv = {...env, NITRO_HOST: '127.0.0.1', NITRO_PORT: '0'};
  for (const key of ['NITRO_UNIX_SOCKET', 'NITRO_SSL_CERT', 'NITRO_SSL_KEY', 'NITRO_APP_BASE_URL', 'NUXT_APP_BASE_URL']) {
    delete serverEnv[key];
  }
  return start(entry, [], serverEnv, cwd);
}

export async function uiOrigin(running) {
  const origin = await until(() => running.stdout().match(/http:\/\/127\.0\.0\.1:(\d+)/)?.[0], running);
  expect(new URL(origin).port).not.toBe('4370');
  return origin;
}
