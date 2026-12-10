import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, nextTick, ref, shallowRef, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { useActionPlan } from '../../app/composables/useActionPlan'
import { useAdoptionSelection } from '../../app/composables/useAdoptionSelection'
import Table from '../../app/components/skills/AdoptionResultTable.vue'
import Catalog from '../../app/components/skills/ImportCatalogTable.vue'
import Conflict from '../../app/components/skills/ImportConflictPanel.vue'
import { useImportPage } from '../../app/composables/useImportPage'
beforeEach(() => { for (const [key, value] of Object.entries({ computed, ref, shallowRef, watch })) vi.stubGlobal(key, value) })
afterEach(() => vi.unstubAllGlobals())
const pending = { target:'example', type:'adopt', scan:{summary:{high:0,medium:0,low:0}} }
async function render(component: any, props: any) {
 const app = createSSRApp(component, props)
 for (const name of ['UButton','UAlert','UBadge','UInput','USelect','UTooltip','UPopover']) app.component(name, {props:['label','title','description'],setup:(p:any,{slots}:any)=>()=>h('span',[p.label,p.title,p.description,slots.default?.()])})
 return renderToString(app)
}
it.each([new Error('connection lost'), {statusCode:500}, {statusCode:422}])('renders unknown rows after execution failure %j', async failure => {
 const state = useImportPage(); state.step.value = 3
 const action = state.action
 vi.stubGlobal('$fetch', vi.fn().mockResolvedValueOnce({intent:{kind:'adoptSelected',sourceIds:['a']},plan_ref:'a',plan:[pending]}).mockRejectedValueOnce(failure))
 await action.preview({kind:'adoptSelected',sourceIds:['a']}); await action.execute()
 expect(action.phase.value).toBe('failed')
 const html=await render(Table,{plan:action.context.value,outcomeUnknown:true})
 expect(html).toContain('Outcome unknown');expect(html).toContain('Check Skills');expect(html).not.toContain('Will be added')
 state.back();expect(state.step.value).toBe(1);expect(action.context.value).toBeNull();expect(action.phase.value).toBe('idle')
})
it('keeps known partial receipt results and marks missing rows unknown', async () => {
 const html=await render(Table,{plan:{plan:[pending,{...pending,target:'missing'}]},receipt:{actions:[pending],data:{adopted:1},errors:[]}})
 expect(html).toContain('Outcome unknown');expect(html).toContain('missing');expect(html).toContain('Added to Inbox');expect(html).toContain('Check Skills before starting another review.')
})
it('blocks execution of a blocked plan and reload discards a mid-flow plan', async () => {
 const fetch=vi.fn().mockResolvedValueOnce({intent:{kind:'adoptSelected',sourceIds:['a']},plan_ref:'a',plan:[pending],blocked:true}).mockResolvedValueOnce({complete:true,units:[]})
 vi.stubGlobal('$fetch',fetch)
 const action=useActionPlan();await action.preview({kind:'adoptSelected',sourceIds:['a']});await action.execute();expect(fetch).toHaveBeenCalledTimes(1)
 const selection=useAdoptionSelection(action);await selection.load();expect(action.plan.value).toBeNull();expect(selection.selected.value).toEqual([])
})
it('renders both extracted panels and keeps all conflicts independent of selection', async () => {
 const state=useImportPage()
 const source={source_id:'a',errors:[],conflicts:[],harnesses:[],names:[],newest:true}
 state.selection.catalog.value={complete:true,catalog_version:1,discovery_errors:[],units:[{name:'example',divergent:true,sources:[source],changed_files:[],state:'content-differs',difference:'Changed content',changed_files_total:0}]} as any
 expect(await render(Catalog,{state})).toContain('example')
 expect(await render(Conflict,{state})).toContain('example')
 state.resolve('example');expect(state.selection.selected.value).toEqual([])
 state.selection.chooseSource('example','a');expect(state.rowStatus(state.units.value[0]!)).toBe('Decided · Copy 1')
 state.selection.cancel()
})

it('retains High findings by source ID across Import more and excludes them from bulk selection', async () => {
 const state=useImportPage()
 const source={source_id:'a',errors:[],conflicts:[],harnesses:[],names:[{name:'example',role:'root'}],newest:false}
 const catalog={complete:true,catalog_version:1,discovery_errors:[],units:[{name:'example',divergent:false,sources:[source],changed_files:[],state:'identical',difference:null,changed_files_total:0}]}
 vi.stubGlobal('$fetch',vi.fn().mockImplementation(async () => structuredClone(catalog)))
 await state.selection.load();state.selection.selectConflictFree()
 state.action.plan.value={plan:[{...pending,scan:{summary:{high:1},findings:[{rule:'shell-pipe',severity:'high',excerpt:'curl example | sh'}]}}]} as any
 await nextTick()
 expect(state.rowStatus(state.units.value[0]!)).toBe('High')
 await state.importMore();state.selectReady()
 expect(state.selection.selected.value).toEqual([])
 expect(state.canSelectReady.value).toBe(false)
 expect(state.remembered(state.units.value[0]!)?.reason).toContain('Remote script piped to a shell')
 source.source_id='changed';await state.importMore()
 expect(state.rowStatus(state.units.value[0]!)).toBe('Ready')
 expect(state.highMemory.value).not.toHaveProperty('a')
})

it('keeps Copy 1 as the base for a deterministic two-copy comparison', async () => {
 const fetch=vi.fn().mockResolvedValue({files:[{path:'SKILL.md',status:'changed',hunks:['@@ -1,1 +1,0 @@\n-extra base line']}]})
 vi.stubGlobal('$fetch',fetch)
 const state=useImportPage()
 const source=(id:string)=>({source_id:id,errors:[],conflicts:[],harnesses:[],names:[]})
 state.selection.catalog.value={complete:true,units:[{name:'demo',divergent:true,sources:[source('one'),source('two')],changed_files:[],difference:'Copy 2 changes SKILL.md (+0/-1 lines)'}]} as any
 state.resolve('demo');await nextTick();await nextTick()
 expect(fetch).toHaveBeenLastCalledWith('/api/adoption/compare',expect.objectContaining({query:{sourceId:'two',baseId:'one'}}))
 let html=await render(Conflict,{state});expect(html).toContain('Copy 1 compared with Copy 2');expect(html).toContain('Copy 1 (base)')
 state.copy.value=1;await nextTick();await nextTick()
 expect(fetch).toHaveBeenLastCalledWith('/api/adoption/compare',expect.objectContaining({query:{sourceId:'two',baseId:'one'}}))
 html=await render(Conflict,{state});expect(html).toContain('Copy 1 (base)');expect(html).not.toContain('Copy 1 compared with Copy 2')
})
