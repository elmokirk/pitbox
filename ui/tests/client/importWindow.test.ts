import { afterEach, it, expect, vi } from 'vitest'
import { createSSRApp, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
const state = vi.hoisted(() => ({ selection: null as any, action: null as any }))
vi.mock('../../app/composables/useActionPlan', () => ({ useActionPlan: () => state.action }))
vi.mock('../../app/composables/useAdoptionSelection', () => ({ useAdoptionSelection: () => state.selection }))
import Page from '../../app/pages/skills/import.vue'
afterEach(() => vi.unstubAllGlobals())
it('renders 35 rows for 400 Skills in one review region', async () => {
 vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
 state.action = { phase: ref('idle'), plan: ref(null), receipt: ref(null), error: ref(''), stale: ref(null), outcomeUnknown: ref(false) }
 state.selection = { catalog: ref({complete:true,units:Array.from({length:400},(_,i) => ({name:`sample-${i}`,divergent:false,sources:[{source_id:String(i),errors:[],conflicts:[],harnesses:[]}]}))}), selected:ref([]), choices:ref({}), loading:ref(false),error:ref(''),canReview:ref(false),canSelectConflictFree:ref(false),canClearSelection:ref(false),newestUndo:ref(null),newestCandidates:ref([]),bulkAvailable:ref([]) }
 const app = createSSRApp(Page)
 for (const name of ['UButton','UBadge','UInput','USelect','UTooltip','UPopover']) app.component(name,{setup:(_:unknown,{slots}:any)=>()=>h('span',slots.default?.())})
 const html=await renderToString(app)
 expect(html.match(/class="unit-row"/g)).toHaveLength(35)
 expect(html.match(/class="review-scroll"/g)).toHaveLength(1)
 expect(html).not.toContain('sample-399')
})
