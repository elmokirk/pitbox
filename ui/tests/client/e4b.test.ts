import { afterEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useAdoptionSelection } from '../../app/composables/useAdoptionSelection'
import { loadHighMemory, saveHighMemory } from '../../app/utils/importHighMemory'
import { installedAgentIds } from '../../app/utils/snapshotSummary'
import { workspaceErrorDetail } from '../../shared/actionError'
afterEach(() => vi.unstubAllGlobals())
it('choosing a copy selects it; clearing removes the decision', async () => {
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValue({ complete:true, units:[{name:'demo',divergent:true,sources:[{source_id:'a',errors:[],conflicts:[],names:[]}]}] }))
  const s = useAdoptionSelection({phase:ref('idle'),cancel:vi.fn()} as any)
  await s.load(); expect(s.selected.value).toEqual([])
  s.chooseSource('demo','a'); expect(s.selected.value).toEqual(['demo']); expect(s.canReview.value).toBe(true)
  s.clearSelection(); expect(s.choices.value).toEqual({})
})
it('persists bounded source memory and tolerates SSR and unavailable storage', () => {
  expect(loadHighMemory()).toEqual({})
  const storage = {getItem:vi.fn(),setItem:vi.fn()}
  vi.stubGlobal('sessionStorage',storage)
  saveHighMemory(Object.fromEntries(Array.from({length:550},(_,i)=>[i.toString(16).padStart(64,'0'),{name:'demo',summary:{high:1},findings:[]}])) as any)
  const saved = storage.setItem.mock.calls[0]![1]
  expect(JSON.parse(saved)).toHaveLength(500)
  storage.getItem.mockReturnValue(saved); expect(Object.keys(loadHighMemory())).toHaveLength(500)
  storage.getItem.mockImplementation(()=>{throw Error()}); expect(loadHighMemory()).toEqual({})
})
it('expands shared general-agent installations into individual agents', () => {
 expect(installedAgentIds([{installed_in:['agents','codex','claude-code']}])).toEqual(['codex','cursor','opencode','pi','claude-code'])
})

it.each([422,503,504])('keeps the server diagnostic for a %s catalog failure and the comparison message', async status => {
 const diagnostic = {code:'request-failed',message:'Server explanation',hint:'Retry the request.'}
 vi.stubGlobal('$fetch',vi.fn().mockRejectedValue({statusCode:status,data:{message:diagnostic.message,data:diagnostic}}))
 const s=useAdoptionSelection({phase:ref('idle'),cancel:vi.fn()} as any)
 await s.load(); expect(workspaceErrorDetail(s.error.value)).toEqual(diagnostic)
 await s.compare('a','b'); expect(s.compareError.value).toBe('Server explanation')
})
