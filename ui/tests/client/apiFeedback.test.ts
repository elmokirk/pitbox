import { expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { useFeedback } from '../../app/composables/useFeedback'

it('toasts lazy API failures, including hydrated server errors, once per failure', async () => {
  vi.stubGlobal('defineNuxtPlugin', (plugin: unknown) => plugin)
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  const payload = reactive({ _errors: { packs: { data: { statusMessage: 'Packs unavailable' } }, requests: null as unknown } })
  const plugin = (await import('../../app/plugins/api-feedback.client')).default as unknown as (app: unknown) => void
  plugin({ payload })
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
