import { expect, it, vi, afterEach } from 'vitest'
import { computed, shallowRef, watch, ref } from 'vue'
import { useAdoptionSelection } from '../../app/composables/useAdoptionSelection'
import { useImportPage } from '../../app/composables/useImportPage'
import { adoptionRows, adoptionBuckets } from '../../app/utils/adoptionResults'
import { loadHighMemory, saveHighMemory } from '../../app/utils/importHighMemory'
afterEach(() => vi.unstubAllGlobals())
it('protects manual choices from newest and sends them to the plan', async () => {
 const source=(id:string,newest=false)=>({source_id:id,newest,errors:[],conflicts:[],names:[]})
 vi.stubGlobal('$fetch',vi.fn().mockResolvedValue({complete:true,units:['manual','open'].map(name=>({name,divergent:true,sources:[source(name+'1'),source(name+'2',true)]}))}))
 const preview=vi.fn(), s=useAdoptionSelection({phase:ref('idle'),cancel:vi.fn(),preview} as any)
 await s.load(); s.chooseSource('manual','manual1'); s.select('open',false)
 expect(s.newestCandidates.value).toHaveLength(1)
 s.selectNewest(); expect(s.choices.value.manual).toBe('manual1'); await s.review()
 expect(preview).toHaveBeenCalledWith({kind:'adoptSelected',sourceIds:['manual1','open2']})
 s.undoNewest(); expect(s.omitted.value).toEqual(['open']); expect(s.choices.value).toEqual({manual:'manual1'})
})
it('keeps identical findings in different bundle members separate',()=>{
 const scan={summary:{high:1},findings:[{rule:'shell',severity:'high',message:'same',file:'SKILL.md',line:1}]}
 const rows=adoptionRows([{target:'bundle',members:[{name:'one',scan},{name:'two',scan}]}],[])
 expect(rows[0]!.findings.map(f=>f.member)).toEqual(['one','two'])
 expect(Object.keys(adoptionBuckets([]))[0]).toBe('Added to Inbox')
})
it('rejects oversized and tampered storage and prunes on quota errors',()=>{
 const getItem=vi.fn(),setItem=vi.fn().mockImplementationOnce(()=>{throw Error('quota')})
 vi.stubGlobal('sessionStorage',{getItem,setItem})
 getItem.mockReturnValue(' '.repeat(65537)); expect(loadHighMemory()).toEqual({})
 for(const bad of ['[]','null','{"bad":{"summary":{"high":1},"findings":[]}}']){getItem.mockReturnValue(bad);expect(loadHighMemory()).toEqual({})}
 const row={name:'demo',status:'Blocked',reason:'Rule',summary:{high:1},findings:[]}
 saveHighMemory({['a'.repeat(64)]:row,['b'.repeat(64)]:row}); expect(setItem).toHaveBeenCalledTimes(2)
 getItem.mockReturnValue(setItem.mock.calls[1]![1]); expect(Object.keys(loadHighMemory())).toEqual(['b'.repeat(64)])
})

it.each(['null','{}','[{"source_id":"a","high":1,"label":"x"}]'])('rejects malformed persisted shapes %s',raw=>{
 vi.stubGlobal('sessionStorage',{getItem:()=>raw});expect(loadHighMemory()).toEqual({})
})
it('rejects nested labels and invalid counts',()=>{
 for(const extra of [{high:-1,label:'x'},{high:'1',label:'x'},{high:1,label:{nested:[]}}, {high:1,label:'x'.repeat(121)}]) {
 vi.stubGlobal('sessionStorage',{getItem:()=>JSON.stringify([{source_id:'a'.repeat(64),...extra}])});expect(loadHighMemory()).toEqual({})
 }
})

it('defaults to attention order and counts only open conflicts',()=>{
 for(const [key,value] of Object.entries({computed,shallowRef,watch,ref}))vi.stubGlobal(key,value)
 const page=useImportPage(), source=(id:string,errors:any[]=[],conflicts:any[]=[])=>({source_id:id,errors,conflicts,names:[],harnesses:[]})
 page.selection.catalog.value={complete:true,units:[
 {name:'a-existing',sources:[source('a',[],[{code:'registry-collision',role:'root'}])]},
 {name:'b-ready',sources:[source('b')]},
 {name:'c-decision',divergent:true,sources:[source('c')]},
 {name:'d-blocked',sources:[source('d',[{code:'invalid-name'}])]},
 {name:'z-high',sources:[source('z')]}
 ]} as any
 page.highMemory.value.z={name:'z-high',status:'High',reason:'Rule',summary:{high:1},findings:[]}
 expect(page.sort.value).toBe('status')
 expect(page.rows.value.map(u=>u.name)).toEqual(['z-high','d-blocked','c-decision','b-ready','a-existing'])
 expect(page.conflicts.value).toHaveLength(1)
 page.selection.chooseSource('c-decision','c');expect(page.conflicts.value).toHaveLength(0)
 page.sort.value='name';expect(page.rows.value[0]!.name).toBe('a-existing')
})
