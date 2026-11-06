import { spawn } from 'node:child_process'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

/** One owned process, one deadline; never use a shell or kill processes by name. */
export function runBounded(executable, args, { cwd, timeoutMs, maxBytes = 8 * 1024 * 1024, output, signal } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new Error('A positive deadline is required')
  const start = performance.now()
  return new Promise(resolve => {
    let child, settled = false, stopping = false, bytes = 0, timer
    const finish = (code, reason) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      child?.stdout?.destroy(); child?.stderr?.destroy()
      resolve({ code, reason, elapsedMs: Math.round(performance.now() - start) })
    }
    const stop = async (code, reason) => {
      if (settled || stopping) return
      stopping = true
      if (child?.pid && process.platform === 'win32') {
        await new Promise(done => {
          const killer = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', shell: false })
          const cleanup = setTimeout(() => { killer.kill(); done() }, 5000)
          const end = () => { clearTimeout(cleanup); done() }
          killer.once('error', end); killer.once('close', end)
        })
      } else if (child?.pid) {
        try { process.kill(-child.pid, 'SIGKILL') } catch { /* direct-child fallback below */ }
      }
      child?.kill('SIGKILL')
      finish(code, reason)
    }
    const abort = () => { void stop(130, 'aborted') }
    if (signal?.aborted) { finish(130, 'aborted'); return }
    try {
      child = spawn(executable, args, { cwd, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    } catch { finish(127, 'unavailable'); return }
    timer = setTimeout(() => { void stop(124, 'timeout') }, timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
    child.once('error', () => finish(127, 'unavailable'))
    child.once('close', code => { if (!stopping) finish(code ?? 1, 'exit') })
    for (const [stream, name] of [[child.stdout, 'stdout'], [child.stderr, 'stderr']]) {
      stream.on('error', () => { void stop(125, 'stream-error') })
      stream.on('data', chunk => {
        if (settled || stopping) return
        bytes += chunk.length
        if (bytes > maxBytes) { void stop(125, 'output-limit'); return }
        output?.(name, chunk)
      })
    }
  })
}

const script = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === script) {
  const cwd = path.resolve(path.dirname(script), '..')
  const require = createRequire(path.join(cwd, 'package.json'))
  const checks = {
    lint: { package: 'eslint', bin: 'bin/eslint.js', args: ['app', 'server', 'shared', '--ext', '.ts,.vue'], deadline: 180000 },
    test: { package: 'vitest', bin: 'vitest.mjs', args: ['run'], deadline: 180000 },
    typecheck: { package: 'nuxt', bin: 'bin/nuxt.mjs', args: ['typecheck'], deadline: 300000 },
    build: { package: 'nuxt', bin: 'bin/nuxt.mjs', args: ['build'], deadline: 300000 }
  }
  const check = process.argv[2], spec = checks[check]
  if (!spec) { console.error('Usage: node scripts/check.mjs lint|test|typecheck|build [CLI options]'); process.exitCode = 2 }
  else {
    const controller = new AbortController()
    const abort = () => controller.abort()
    process.once('SIGINT', abort); process.once('SIGTERM', abort)
    try {
      const entry = path.join(path.dirname(require.resolve(`${spec.package}/package.json`)), spec.bin)
      console.error(`[ui-check] ${check}: deadline ${spec.deadline / 1000}s, cleanup at most 5s`)
      const result = await runBounded(process.execPath, [entry, ...spec.args, ...process.argv.slice(3)], { cwd, timeoutMs: spec.deadline, signal: controller.signal, output: (name, chunk) => process[name].write(chunk) })
      console.error(`[ui-check] ${check}: ${result.reason}, exit ${result.code}, ${result.elapsedMs}ms`)
      process.exitCode = result.code
    } catch { console.error('[ui-check] Check unavailable; install UI dependencies with npm ci'); process.exitCode = 127 }
    finally { process.off('SIGINT', abort); process.off('SIGTERM', abort) }
  }
}
