import { access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runBounded } from '../../scripts/check.mjs'
import { homeEnv } from '../../../tests/fixtures/stranger.mjs'
import { createCaptureWorkspace } from '../../../tests/fixtures/workspaces/visual.mjs'
import { bringInstalledFixture } from '../../../tests/fixtures/bring-installed.mjs'
import { createScaleFixture } from '../../../tests/fixtures/scale.mjs'

export const repository = fileURLToPath(new URL('../../..', import.meta.url))

/** The workspace and environment of a fixture profile, for a server the test starts itself (the real launcher). */
export async function fixtureWorkspace(profile) {
  const fixture = profile === 'bring-installed-scale' ? bringInstalledFixture({empty:true})
    : profile === 'clean-inbox-scale' ? cleanInboxScale() : await createCaptureWorkspace(profile)
  const env = { ...fixture.env, ...homeEnv(fixture.home, {}), PITBOX_ROOT: fixture.root, PITBOX_PROJECT: fixture.root,
    PITBOX_PACKAGE: repository }
  return { fixture, env }
}

export async function startFixtureUi(profile) {
  const entry = path.join(repository, 'ui/.output/server/index.mjs')
  await access(entry).catch(() => {
    throw new Error('CAPTURE_BUILD_MISSING: Built UI entry is missing. Run npm run build --prefix ui.')
  })
  const { fixture, env } = await fixtureWorkspace(profile)
  const controller = new AbortController()
  // Fixture extras (fake gh, debug seams) first: the fixture's own home and workspace must win.
  const options = {
    ...env,
    NITRO_HOST: '127.0.0.1',
    NITRO_PORT: '0',
    NITRO_UNIX_SOCKET: '',
    NITRO_SSL_CERT: '',
    NITRO_SSL_KEY: '',
    NITRO_APP_BASE_URL: '/',
    NUXT_APP_BASE_URL: '/',
  }
  // Stands in for the launcher's IPC channel: the server's session secret comes back on stdout of this test child only.
  const announce = `process.send = m => process.stdout.write('PITBOX_TEST_SESSION ' + m.secret + '\\n')`
  const setup = `Object.assign(process.env, JSON.parse(process.argv[1])); ${announce}; await import(process.argv[2])`
  const signal = controller.signal
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  let output = '', sessionSecret = ''
  let ready
  const url = new Promise(resolve => { ready = resolve })
  const running = runBounded(process.execPath, ['--input-type=module', '-e', setup, JSON.stringify(options), new URL('../../.output/server/index.mjs', import.meta.url).href], {
    cwd: fixture.root, signal, timeoutMs: 300_000,
    output(name, chunk) {
      if (name !== 'stdout') return
      output = (output + chunk).slice(-2048)
      sessionSecret ||= output.match(/^PITBOX_TEST_SESSION ([0-9a-f]{64})\s*$/m)?.[1] || ''
      const address = output.match(/^Listening on http:\/\/127\.0\.0\.1:(\d+)\s*$/m)
      if (address) ready(`http://127.0.0.1:${address[1]}/`)
    },
  })
  const dispose = async () => {
    stop()
    await running
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    await fixture.dispose()
  }
  const timeout = setTimeout(() => ready(null), 20_000)
  try {
    const baseURL = await Promise.race([url, running.then(() => null)])
    if (!baseURL || new URL(baseURL).port === '4370') {
      throw new Error('CAPTURE_LISTENER: The synthetic UI did not announce a permitted local port. Check the build and retry.')
    }
    for (const route of ['api/registry', 'api/harness-audit']) {
      const response = await fetch(new URL(route, baseURL), { signal: AbortSignal.timeout(20_000) })
      const expected = profile === 'legacy-layout'
        ? response.status === 422 && (await response.clone().json()).data?.errors?.some(error => error.code === 'legacy-layout')
        : response.ok
      if (!expected) {
        throw new Error('CAPTURE_FIXTURE_DATA: The UI could not load synthetic registry and audit data. Check the fixture and rebuild the UI.')
      }
      await response.arrayBuffer()
    }
    return { baseURL, dispose, home: fixture.home, root: fixture.root, sessionSecret }
  } catch (error) {
    await dispose()
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

function cleanInboxScale() {
  const fixture = createScaleFixture({ updateCount: 0, blockedInbox: false })
  return { ...fixture, dispose: fixture.cleanup }
}
