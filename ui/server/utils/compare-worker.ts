import { Worker } from 'node:worker_threads'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { acquireLane } from './cli-lanes'
import { PACKAGE_ROOT } from './pitbox'
export async function compareWorker(copies: Array<{ path: string; sha256: string | null }>, cached: unknown, signal?: AbortSignal, verifyOnly = false) {
 const externalSignal = signal
 const controller = new AbortController()
 const forward = () => controller.abort(createError({ statusCode: 499, statusMessage: 'Comparison cancelled' }))
 externalSignal?.addEventListener('abort', forward, { once: true })
 if (externalSignal?.aborted) forward()
 const deadline = setTimeout(() => controller.abort(createError({ statusCode: 504, statusMessage: 'Comparison timed out; retry the comparison' })), 60000)
 signal = controller.signal
 try {
 const release = await acquireLane('compare', signal)
 return await new Promise<any>((resolve, reject) => {
   let worker: Worker
   try { worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    (async () => {
     const { copiedSourceHash } = await import(workerData.adopt);
     const { assertUnlinkedPath, compareSides, directorySide } = await import(workerData.diff);
     for (const copy of workerData.copies) {
      assertUnlinkedPath(copy.path);
      if (copy.sha256 !== null && copiedSourceHash(copy.path) !== copy.sha256) { parentPort.postMessage({error:'changed'}); return; };
     }
     const [source, base] = workerData.copies;
     parentPort.postMessage(workerData.verifyOnly ? {verified:true} : workerData.cached || compareSides(base ? directorySide(base.path) : { files: new Map(), truncated: false }, directorySide(source.path)));
    })().catch(error => { console.error(error); parentPort.postMessage({error:'failed'}); });
   `, { eval: true, resourceLimits: { maxOldGenerationSizeMb: 128 }, workerData: { copies, cached, verifyOnly, adopt: pathToFileURL(path.join(PACKAGE_ROOT, 'scripts/commands/adopt.mjs')).href, diff: pathToFileURL(path.join(PACKAGE_ROOT, 'scripts/lib/copy-diff.mjs')).href } }) } catch (error) { release(); console.error('Pitbox comparison worker unavailable', error); reject(createError({ statusCode: 500, statusMessage: 'Comparison failed; retry the comparison' })); return }
   const abort = () => { void worker.terminate(); reject(signal!.reason) }
   signal?.addEventListener('abort', abort, { once: true })
   if (signal?.aborted) abort()
   let received = false
   const failed = (detail: unknown) => {
    console.error('Pitbox comparison failed', detail)
    reject(createError({ statusCode: 500, statusMessage: 'Comparison failed; retry the comparison' }))
    void worker.terminate()
   }
   worker.once('message', (value: any) => {
    received = true
    if (value?.error === 'changed' && Object.keys(value).length === 1) reject(createError({ statusCode: 409, statusMessage: 'Source changed; reload the catalog' }))
    else if (verifyOnly ? value?.verified === true && Object.keys(value).length === 1 : validDiff(value)) resolve(value)
    else failed('Invalid worker response')
   })
   worker.once('error', failed)
   worker.once('exit', () => { clearTimeout(deadline); signal?.removeEventListener('abort', abort); release(); if (!received && !signal?.aborted) failed('Worker exited without result') })
  })
 } finally { clearTimeout(deadline); externalSignal?.removeEventListener('abort', forward) }
}

function validDiff(value: any): boolean {
 return !!value && Array.isArray(value.files) && value.files.length <= 4096 && value.files.every((file: any) => file && typeof file.path === 'string' && file.path.length <= 4096 && validFile(file) && ['same', 'added', 'removed', 'changed'].includes(file.status))
  && !!value.counts && ['added', 'removed', 'changed', 'same'].every(key => Number.isInteger(value.counts[key]) && value.counts[key] >= 0)
  && typeof value.truncated === 'boolean' && typeof value.hunks_omitted === 'boolean' && Number.isFinite(value.total_changed_lines)
  && [null, 'workspace', 'compared'].includes(value.newer)
}

function validFile(file: any): boolean {
 return ['lines_added','lines_removed'].every(k => file[k] === undefined || file[k] === null || Number.isInteger(file[k]) && file[k] >= 0 && file[k] <= 1000000)
 && ['mtime_workspace','mtime_compared','note'].every(k => file[k] === undefined || file[k] === null || typeof file[k] === 'string' && file[k].length <= 4096)
 && ['binary','hunks_truncated','line_endings_differ'].every(k => file[k] === undefined || typeof file[k] === 'boolean')
 && (file.hunks === undefined || Array.isArray(file.hunks) && file.hunks.length <= 4096 && file.hunks.every((h: unknown) => typeof h === 'string' && h.length <= 524288) && file.hunks.reduce((n: number,h: string)=>n+h.length,0) <= 524288)
}
