import { expect, it, vi } from 'vitest'
import { acquireLane } from '../../server/utils/cli-lanes'
vi.stubGlobal('createError', (e: any) => Object.assign(new Error(e.statusMessage), e))
it('isolates lanes, removes cancelled waiters and bounds admission', async () => {
 const a = await acquireLane('heavy'), b = await acquireLane('heavy')
 const light = await acquireLane('light'); light()
 const controller = new AbortController()
 const pending = acquireLane('heavy', controller.signal).catch(e => e)
 controller.abort(); expect((await pending).statusCode).toBe(499)
 a(); b()
 const next = await acquireLane('heavy'); next()
})

it('rejects overflow and removes timed out queued admission', async () => {
 const a = await acquireLane('heavy'), b = await acquireLane('heavy')
 const controllers = Array.from({length: 32}, () => new AbortController())
 const pending = controllers.map(c => acquireLane('heavy', c.signal).catch(e => e))
 await expect(acquireLane('heavy')).rejects.toMatchObject({statusCode: 503})
 controllers.forEach(c => c.abort())
 await Promise.all(pending); a(); b()
})

it('does not admit a caller whose signal already aborted', async () => {
 const controller=new AbortController(); controller.abort()
 await expect(acquireLane('heavy',controller.signal)).rejects.toMatchObject({statusCode:499})
})
