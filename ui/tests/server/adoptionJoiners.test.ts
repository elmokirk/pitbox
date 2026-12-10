import { beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ calls: [] as any[], compare: vi.fn(), diff: vi.fn() }))
vi.mock('../../server/utils/pitbox', () => ({
 adoptionSelectionLimit: () => 500, scanForView: vi.fn(), readCopyDiff: state.diff,
 orderedWorkspaceOperation: (load: () => Promise<unknown>) => load(),
 runSkillctl: vi.fn((_args, _time, _blocked, signal) => new Promise((resolve, reject) => {
  state.calls.push({ signal, resolve }); signal.addEventListener('abort', () => reject({statusCode:499}))
 }))
}))
vi.mock('../../server/utils/compare-worker', () => ({ compareWorker: state.compare }))
beforeEach(() => { vi.resetModules(); state.calls = []; state.compare.mockReset(); state.diff.mockReset(); vi.stubGlobal('createError', (e: any) => Object.assign(new Error(e.statusMessage), e)) })
const empty = { data: { catalog_version:1, complete:true, units:[], discovery_errors:[] } }
it('cancels a shared catalog only after all joiners abort and starts fresh afterwards', async () => {
 const {adoptionCatalog}=await import('../../server/utils/adoption')
 const a=new AbortController(), b=new AbortController()
 const first=adoptionCatalog(a.signal).catch(e=>e), second=adoptionCatalog(b.signal).catch(e=>e)
 a.abort(); expect((await first).statusCode).toBe(499); expect(state.calls[0].signal.aborted).toBe(false)
 b.abort(); expect((await second).statusCode).toBe(499); expect(state.calls[0].signal.aborted).toBe(true)
 const third=adoptionCatalog(); expect(state.calls).toHaveLength(2)
 state.calls[1].resolve(empty); expect((await third).complete).toBe(true)
})
it('keeps a live catalog joiner and verifies hashes only before the audited no-base diff', async () => {
 const {adoptionCatalog,adoptionCompare}=await import('../../server/utils/adoption')
 const a=new AbortController(); const first=adoptionCatalog(a.signal).catch(e=>e), second=adoptionCatalog()
 a.abort(); await first
 const id='a'.repeat(64)
 state.calls[0].resolve({data:{...empty.data, units:[{name:'sample',divergent:false,state:'identical',difference:null,changed_files:[],changed_files_total:0,sources:[{source_id:id,sha256:id,path:'/sample',newest:false,harnesses:[],names:[],conflicts:[],errors:[],scan_status:'pending'}]}]}})
 await second; state.diff.mockResolvedValue({files:[]})
 await adoptionCompare({sourceId:id})
 expect(state.compare).toHaveBeenCalledWith(expect.any(Array),undefined,undefined,true)
 expect(state.diff).toHaveBeenCalledTimes(1)
})
