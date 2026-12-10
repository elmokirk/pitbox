import { expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick, reactive } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { useFeedback } from '../../app/composables/useFeedback'
import { provideOperations, useOperations } from '../../app/composables/useOperations'
import WorkspaceActionTooltip from '../../app/components/actions/WorkspaceActionTooltip.vue'

it('refreshes Operations on a busy error and explains why write buttons are disabled', async () => {
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  const child = defineComponent({
    setup() {
      const { state, activity } = useOperations()
      useFeedback().failure('Apply changes', { data: { data: {
        code: 'workspace-busy', message: 'Activating Skills is running.', hint: 'Follow it in Operations.'
      } } })
      expect(activity.value).toBe(1)
      state.value.current_operation = { label: 'Activating Skills', done: 1, total: 3, eta_seconds: 12 } as NonNullable<typeof state.value.current_operation>
      return () => h(WorkspaceActionTooltip, { write: true }, {
        default: ({ busy }: { busy: boolean }) => h('button', { disabled: busy }, 'Turn off')
      })
    }
  })
  const app = createSSRApp({ setup() { provideOperations(); return () => h(child) } })
  app.component('UTooltip', { props: ['text'], setup: (props, { slots }) => () => h('div', { title: props.text }, slots.default?.()) })
  const html = await renderToString(app)
  expect(html).toContain('title="Activating Skills is running (1/3, about 12 sec left). Available when it finishes; follow it in Operations."')
  expect(html).toContain('<button disabled>Turn off</button>')
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('Follow it in Operations.') }))
})

it('toasts lazy API failures once per failure after the app is ready', async () => {
  vi.stubGlobal('defineNuxtPlugin', (plugin: unknown) => plugin)
  let ready!: () => void
  vi.stubGlobal('onNuxtReady', (callback: () => void) => { ready = callback })
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  const payload = reactive({ _errors: { packs: { data: { statusMessage: 'Packs unavailable' } }, requests: null as unknown } })
  const plugin = (await import('../../app/plugins/api-feedback.client')).default as unknown as (app: unknown) => void
  plugin({ payload })
  expect(add).not.toHaveBeenCalled()
  ready()
  expect(add).toHaveBeenLastCalledWith({ title: 'Load packs', description: 'Packs unavailable', color: 'error' })
  payload._errors.requests = { data: { statusMessage: 'Requests unavailable' } }
  await nextTick()
  expect(add).toHaveBeenCalledTimes(2)
  expect(add).toHaveBeenLastCalledWith({ title: 'Load requests', description: 'Requests unavailable', color: 'error' })
})

it('accepts non-object error bodies without hiding the inline failure', () => {
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  expect(useFeedback().failure('Upload file', { data: 'Unavailable', message: 'Upload unavailable' })).toBe('Upload unavailable')
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ description: 'Upload unavailable' }))
})
