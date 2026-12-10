import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import UpdateCheckDialog from '../../app/components/skills/UpdateCheckDialog.vue'
import UpdateCheckButton from '../../app/components/skills/UpdateCheckButton.vue'
import { useUpdateCheck } from '../../app/composables/useUpdateCheck'
import { useActionPlan } from '../../app/composables/useActionPlan'
import type { ActionPreview } from '../../shared/types/pitbox'
const mock = vi.hoisted(() => ({ action: null as any, onSuccess: undefined as (() => Promise<void> | void) | undefined }))
vi.mock('../../app/composables/useActionPlan', async original => ({ ...await original<typeof import('../../app/composables/useActionPlan')>(), useActionPlan: vi.fn() }))
const originalAction = (await vi.importActual<typeof import('../../app/composables/useActionPlan')>('../../app/composables/useActionPlan')).useActionPlan
let states: Map<string, any>
const skills = [{ name: 'demo', lifecycle: 'active', origin_url: 'https://github.com/example/source' }]
const clean = { summary: { high: 0, medium: 0, low: 0 }, findings: [] }
const plan = (rows: any[] = [], extra = {}): ActionPreview => ({ intent: { kind: 'updateAll' }, plan_ref: 'a'.repeat(64), plan: rows, warnings: [], update: { total: 1, checked: 1, repos: ['example/source'], errors: [] }, ...extra })
beforeEach(() => {
  states = new Map()
  for (const [name, value] of Object.entries({ computed, shallowRef, ref, watch, useState: (key: string, init: () => unknown) => { if (!states.has(key)) states.set(key, ref(init())); return states.get(key) }, refreshNuxtData: vi.fn() })) vi.stubGlobal(name, value)
  mock.action = originalAction()
  vi.mocked(useActionPlan).mockImplementation(onSuccess => { mock.onSuccess = onSuccess; return mock.action })
})
afterEach(() => vi.unstubAllGlobals())
async function render(component = UpdateCheckDialog, entries = skills) {
  const buttons: Record<string, () => unknown> = {}
  const app = createSSRApp(component as any, { skills: entries, open: true })
  app.component('UModal', { setup: (_: unknown, { attrs, slots }: any) => () => h('div', attrs, [slots.body?.(), slots.footer?.()]) })
  app.component('UButton', { props: ['label'], setup: (p: any, { attrs, slots }: any) => { buttons[p.label] = attrs.onClick; return () => h('button', attrs, [p.label, slots.default?.()]) } })
  app.component('UBadge', { setup: (_: unknown, { slots }: any) => () => h('span', slots.default?.()) })
  app.component('UIcon', { render: () => h('i') })
  return { html: await renderToString(app), buttons }
}
it('explains no origins and never checks automatically', async () => {
  const fetch = vi.fn(); vi.stubGlobal('$fetch', fetch)
  const { html } = await render(UpdateCheckDialog, [])
  expect(html).toContain('Only Skills ingested from GitHub can be updated')
  expect(fetch).not.toHaveBeenCalled()
})
it('requires a deliberate check and explains network and progress', async () => {
  const fetch = vi.fn(() => new Promise(() => {})); vi.stubGlobal('$fetch', fetch)
  const { html, buttons } = await render()
  expect(html).toContain('Checks the source repositories of 1 Skills with a recorded Source. Needs network; nothing is written.')
  buttons['Check sources']!()
  expect(fetch).toHaveBeenCalledWith('/api/actions/preview', { method: 'POST', body: { intent: { kind: 'updateAll' } } })
  expect((await render()).html).toContain('Checking 1 sources...')
})
it('shows all current only when every source was checked', async () => {
  mock.action.plan.value = plan([{ target: 'demo', changed: false, scan: clean }]); mock.action.phase.value = 'ready'
  expect((await render()).html).toContain('All 1 Skills match their sources')
  mock.action.plan.value = plan([], { warnings: [{ message: 'demo not found upstream' }], update: { total: 1, checked: 0, repos: [], errors: [] } })
  expect((await render()).html).not.toContain('All 1 Skills match')
})
it('shows changed files, versions, scans and copies backed up and re-synced', async () => {
  mock.action.plan.value = plan([{ target: 'demo', changed: true, from_version: '1.0.0', added_files: 2, changed_files: 3, removed_files: 1, scan: clean, resync_backups: [{ target: 'pi', backup_dir: 'registry/_backups/demo/pi-placeholder' }] }, { type: 'projection', target: 'REPO_MAP.md' }]); mock.action.phase.value = 'ready'
  const { html } = await render()
  for (const text of ['demo', '1.0.0', '+2', '~3', '-1', 'No findings', 'Pi', 'Back up and reinstall', '1 updates ready', '0 unchanged', '0 Inbox Skills not included', '1 installed copies to refresh', 'Update &amp; install Active']) expect(html).toContain(text)
})
it('keeps the healthy update actionable and shows the failed Skill and recovery', async () => {
  const error = { code: 'clone-failed', skill: 'unavailable-skill', message: 'The source is unavailable.', hint: 'Check repository access and retry.' }
  mock.action.plan.value = plan([{ target: 'demo', changed: true }], { items: [{ skill: error.skill, status: 'failed', error }], update: { total: 2, checked: 1, repos: [], errors: [error] } })
  mock.action.phase.value = 'ready'
  const { html, buttons } = await render()
  for (const text of ['demo', error.skill, error.message, error.hint, error.code]) expect(html).toContain(text)
  expect(html).not.toContain('Batch blocked')
  expect(html).not.toMatch(/disabled[^>]*>Update &amp; install Active/)
  const execute = vi.spyOn(mock.action, 'execute').mockResolvedValue(undefined)
  buttons['Update & install Active']!()
  expect(execute).toHaveBeenCalledOnce()
})
it('blocks high findings, shows the finding and CLI review commands without an override', async () => {
  mock.action.plan.value = plan([{ target: 'demo', changed: true, scan: { summary: { high: 1, medium: 0, low: 0 }, findings: [{ severity: 'high', rule: 'shell-pipe', file: 'setup.sh', line: 1, message: 'Unreviewed remote script' }] } }]); mock.action.phase.value = 'ready'
  const { html } = await render()
  for (const text of ['Batch blocked', 'Unreviewed remote script', 'pitbox update --all --check --json', '--allow-findings']) expect(html).toContain(text)
  expect(html).toMatch(/disabled[^>]*>Update &amp; install Active/)
})
it('retains session results, replaces them on a new check and shows the toolbar badge', async () => {
  const state = useUpdateCheck()
  state.last.value = plan([{ target: 'demo', changed: true }])
  expect(useUpdateCheck().names.value).toEqual(['demo'])
  expect((await render(UpdateCheckButton)).html).toContain('1 updates')
  state.last.value = plan([])
  expect(state.names.value).toEqual([])
  expect((await render(UpdateCheckButton)).html).not.toContain('1 updates')
})
it('carries the reviewed plan_ref to execute and never executes a blocked plan', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(plan([{ target: 'demo', changed: true }])).mockResolvedValueOnce({ actions: [], warnings: [], errors: [] })
  vi.stubGlobal('$fetch', fetch)
  const action = originalAction()
  await action.preview({ kind: 'updateAll' }); await action.execute()
  expect(fetch).toHaveBeenLastCalledWith('/api/actions/execute', { method: 'POST', body: { intent: { kind: 'updateAll' }, plan_ref: 'a'.repeat(64) } })
  action.plan.value = plan([], { blocked: true }); action.phase.value = 'ready'
  await action.execute(); expect(fetch).toHaveBeenCalledTimes(2)
})

it('refreshes registry and audit after a receipt and clears only confirmed updates', async () => {
  const state = useUpdateCheck()
  state.last.value = plan([{ target: 'demo', changed: true }, { target: 'other', changed: true }])
  await render()
  mock.action.receipt.value = { actions: [{ target: 'demo', result: 'updated' }], warnings: [], errors: [{ message: 'other failed' }] }
  await mock.onSuccess!()
  expect(state.names.value).toEqual(['other'])
  expect(refreshNuxtData).toHaveBeenCalledWith(['registry', 'harness-audit'])
})

it('accepts no origins without inventing an executable reference', async () => {
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValue(plan([], { blocked: true, plan_ref: '', update: { total: 0, checked: 0, repos: [], errors: [] } })))
  const action = originalAction()
  await action.preview({ kind: 'updateAll' }); await action.execute()
  expect(action.phase.value).toBe('ready')
  expect($fetch).toHaveBeenCalledTimes(1)
})

it('labels scan-high errors as security blocks and offers a copied per-Skill command', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  mock.action.plan.value = plan([{ target: 'demo', changed: true, scan: { summary: { high: 1, medium: 0, low: 0 }, findings: [{ severity: 'high', rule: 'shell-pipe', file: 'setup.sh', line: 1, message: 'Unreviewed remote script' }] } }], {
    blocked: true, update: { total: 1, checked: 1, repos: [], errors: [{ code: 'scan-high', message: 'demo: 1 high scan finding' }] }
  })
  mock.action.phase.value = 'ready'
  const { html, buttons } = await render()
  expect(html).toContain('Blocked by security scan')
  expect(html).not.toContain('Source check failed')
  expect(html).toContain('demo: 1 high scan finding')
  expect(html).toContain('pitbox update demo')
  expect(html).not.toContain('keeps the rest of the batch safe')
  expect(html).toContain('Review the findings first.')
  expect(html).toContain('preview only')
  expect(html).not.toContain('pitbox update demo --allow-findings')
  expect(html).toContain('Resolve the security scan findings before updating this batch.')
  expect(html).toMatch(/disabled[^>]*>Update &amp; install Active/)
  await buttons['Copy update command for demo']!()
  expect(writeText).toHaveBeenCalledWith('pitbox update demo')
  const execute = vi.spyOn(mock.action, 'execute')
  buttons['Update & install Active']!()
  expect(execute).not.toHaveBeenCalled()
})

it('renders medium findings per Skill with severity badges and keeps a medium-only batch enabled', async () => {
  const finding = { severity: 'medium', rule: 'external-url', file: 'SKILL.md', line: 3, message: 'Review external endpoint' }
  mock.action.plan.value = plan([{ target: 'demo', changed: true, scan: { summary: { high: 0, medium: 1, low: 0 }, findings: [finding] } }], {
    warnings: [{ type: 'scan-finding', skill: 'demo', ...finding }]
  })
  mock.action.phase.value = 'ready'
  const { html } = await render()
  expect(html).toContain('demo: source findings')
  expect(html).toContain('1 medium hidden')
  expect(html).not.toContain('Review external endpoint')
  expect(html).not.toContain('Batch blocked')
  expect(html).not.toMatch(/disabled[^>]*>Update &amp; install Active/)
})

it('labels clone failures as source errors and enables a clean changed plan', async () => {
  mock.action.plan.value = plan([{ target: 'demo', changed: true, scan: clean }], {
    blocked: true, update: { total: 2, checked: 1, repos: [], errors: [{ code: 'clone-failed', message: 'Source unavailable' }] }
  })
  mock.action.phase.value = 'ready'
  expect((await render()).html).toContain('Source check failed')
  mock.action.plan.value = plan([{ target: 'demo', changed: true, scan: clean }])
  const { html } = await render()
  expect(html).toContain('No findings')
  expect(html).not.toMatch(/disabled[^>]*>Update &amp; install Active/)
})

it('summarizes the mixed update receipt after applying the reviewed changes', async () => {
  const diagnostic = { skill: 'unavailable-skill', code: 'clone-failed', message: 'The source is unavailable.', hint: 'Check repository access and retry.' }
  const applied = {
    actions: [{ target: 'demo', result: 'updated' }], warnings: [], errors: [diagnostic],
    data: { items: [{ skill: 'demo', status: 'succeeded' }, { skill: diagnostic.skill, status: 'failed', error: diagnostic }] }
  }
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValueOnce(plan([{ target: 'demo', changed: true }])).mockResolvedValueOnce(applied))
  await mock.action.preview({ kind: 'updateAll' })
  await mock.action.execute()
  const { html } = await render()
  expect(html).toContain('Some Skills were updated')
  expect(html).toContain('1 needs attention')
  expect(html).not.toContain('Action failed')
  expect(html).not.toContain('Check sources, review changes')
  expect(html).not.toMatch(/>[^<]*(?:receipt|inventory|observed state)[^<]*</i)
  expect(html).not.toContain('Refreshing your Skills list')
  mock.action.progress.value = 'verifying'
  expect((await render()).html).toContain('Refreshing your Skills list')
})
