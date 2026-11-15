import { afterEach, expect, it, vi } from 'vitest'
import { computed, ref, shallowRef, toRef, watch } from 'vue'
import { useSkillCatalog } from '../../app/composables/useSkillCatalog'
afterEach(() => vi.unstubAllGlobals())

it('serializes lock-taking refreshes and ignores a duplicate click until completion', async () => {
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, toRef, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  const reads = vi.fn(async () => {})
  vi.stubGlobal('useLazyFetch', () => ({ data: ref({ skills: [], harnesses: {} }), pending: ref(false), error: ref(null), refresh: reads }))
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const calls: string[] = []
  vi.stubGlobal('$fetch', async (url: string) => {
    calls.push(url)
    if (url === '/api/registry') await gate
    else expect(reads).not.toHaveBeenCalled()
    return {}
  })
  const catalog = useSkillCatalog()
  const first = catalog.refresh()
  const second = catalog.refresh()
  try {
    expect(catalog.refreshing.value).toBe(true)
    expect(calls).toEqual(['/api/registry'])
    expect(reads).not.toHaveBeenCalled()
    expect(add).not.toHaveBeenCalled()
  } finally { release(); await Promise.all([first, second]) }
  expect(calls).toEqual(['/api/registry', '/api/harness-audit'])
  expect(reads).toHaveBeenCalledTimes(2)
  expect(add).toHaveBeenCalledTimes(1)
  expect(catalog.refreshing.value).toBe(false)
})

it.each(['/api/registry', '/api/harness-audit'])('keeps a failed %s refresh visible and allows retry', async failed => {
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, toRef, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  const reads = vi.fn(async () => {})
  vi.stubGlobal('useLazyFetch', () => ({ data: ref({ skills: [], harnesses: {} }), pending: ref(false), error: ref(null), refresh: reads }))
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  const fetch = vi.fn(async (url: string) => { if (url === failed) throw new Error('Workspace busy'); return {} })
  vi.stubGlobal('$fetch', fetch)
  const catalog = useSkillCatalog()
  await catalog.refresh()
  expect(catalog.refreshError.value).toContain('Workspace busy')
  expect(catalog.refreshing.value).toBe(false)
  expect(reads).not.toHaveBeenCalled()
  expect(add).not.toHaveBeenCalledWith({ title: 'Updated just now' })
  fetch.mockImplementation(async () => ({}))
  await catalog.refresh()
  expect(catalog.refreshError.value).toBe('')
  expect(add).toHaveBeenCalledWith({ title: 'Updated just now' })
})

it('announces inventory refresh only after every read succeeds', async () => {
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, toRef, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  const error = ref<unknown>(null)
  vi.stubGlobal('useLazyFetch', () => ({ data: ref({ skills: [], harnesses: {} }), pending: ref(false), error, refresh: async () => {} }))
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  vi.stubGlobal('$fetch', async () => ({}))
  const catalog = useSkillCatalog()
  await catalog.refresh()
  expect(add).toHaveBeenCalledWith({ title: 'Updated just now' })
  add.mockClear()
  error.value = new Error('read failed')
  await catalog.refresh()
  expect(add).not.toHaveBeenCalledWith({ title: 'Updated just now' })
  expect(catalog.refreshError.value).toContain('read failed')
})

it('exposes reactive audit loading, errors and stale results while preserving the last observation', async () => {
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, toRef, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  const audit = { data: ref<any>(null), pending: ref(true), error: ref<any>(null), refresh: async () => {} }
  vi.stubGlobal('useLazyFetch', (url: string) => url === '/api/harness-audit' ? audit : { data: ref({ skills: [{ name: 'alpha' }] }), pending: ref(false), error: ref(null), refresh: async () => {} })
  const catalog = useSkillCatalog()
  expect(catalog.auditState.value).toBe('loading')
  audit.data.value = { skills: [{ name: 'alpha', kind: {} }], install_targets: [], stale: false }
  audit.pending.value = false
  await Promise.resolve()
  expect(catalog.auditState.value).toBe('ready')
  audit.pending.value = true
  expect(catalog.auditState.value).toBe('refreshing')
  audit.pending.value = false
  audit.error.value = { statusCode: 503, data: { data: { errors: [{ code: 'workspace-busy' }] } } }
  audit.data.value = null
  expect(catalog.auditState.value).toBe('busy')
  expect(catalog.auditRows.value?.map(row => row.name)).toEqual(['alpha'])
  audit.error.value = new Error('Read failed')
  expect(catalog.auditState.value).toBe('error')
  audit.error.value = null
  audit.data.value = { skills: [], stale: true }
  expect(catalog.auditState.value).toBe('stale')
})
