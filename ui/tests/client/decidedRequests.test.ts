import { expect, it } from 'vitest'
import { ref } from 'vue'
import { useDecidedRequests } from '../../app/composables/useDecidedRequests'
import type { RequestsResponse } from '../../shared/types/pitbox'

it('keeps approved follow-ups across re-fetch and reload without browser storage or a today limit', () => {
  const approved = { id: 'req-demo', skill: 'demo', action: 'sync', targets: ['pi', 'claude-code'], status: 'approved', requested_by: 'claude-code', decided_at: '2020-01-01T00:00:00Z' }
  const response = () => ({ pending: [], decided: [approved] })
  const data = ref<RequestsResponse>(response())
  const first = useDecidedRequests(data)
  expect(first.approved.value).toEqual([approved])
  data.value = response()
  expect(first.approved.value).toEqual([approved])
  expect(useDecidedRequests(ref(response())).approved.value).toEqual([approved])
  expect(first.today.value).toEqual([])
})

it('keeps today decisions separate and offers follow-ups only for approved lifecycle or sync requests', () => {
  const common = { skill: 'demo', targets: ['pi'], decided_at: new Date().toISOString() }
  const data = ref({ pending: [], decided: [
    { ...common, id: 'activate', action: 'activate', status: 'approved' },
    { ...common, id: 'proposal', action: 'propose', status: 'approved' },
    { ...common, id: 'denied', action: 'sync', status: 'denied' }
  ] })
  const state = useDecidedRequests(data)
  expect(state.approved.value.map(request => request.id)).toEqual(['activate'])
  expect(state.today.value.map(request => request.id)).toEqual(['proposal', 'denied'])
})

it('moves completed approvals and both denial spellings into today history only', () => {
  const common = { skill: 'demo', action: 'sync', targets: ['pi'], decided_at: new Date().toISOString() }
  const data = ref({ pending: [], decided: [
    { ...common, id: 'waiting', status: 'approved' },
    { ...common, id: 'done', status: 'approved', completed: true },
    { ...common, id: 'old', status: 'approved', completed: true, decided_at: '2020-01-01' },
    { ...common, id: 'denied', status: 'denied' },
    { ...common, id: 'rejected', status: 'rejected' }
  ] })
  const state = useDecidedRequests(data)
  expect(state.approved.value.map(row => row.id)).toEqual(['waiting'])
  expect(state.today.value.map(row => row.id)).toEqual(['done', 'denied', 'rejected'])
})
