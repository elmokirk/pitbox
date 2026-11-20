const lanes = { heavy: { running: 0, limit: 2, queue: [] as Array<() => void> }, light: { running: 0, limit: 4, queue: [] as Array<() => void> }, compare: { running: 0, limit: 1, queue: [] as Array<() => void> } }
export function acquireLane(name: keyof typeof lanes, signal?: AbortSignal): Promise<() => void> {
 const lane = lanes[name]
 return new Promise((resolve, reject) => {
  const abort = () => {
   const index = lane.queue.indexOf(admit)
   if (index >= 0) lane.queue.splice(index, 1)
   reject((signal?.reason?.statusCode ? signal.reason : undefined) || createError({ statusCode: 499, statusMessage: 'Comparison cancelled' }))
  }
  const admit = () => {
   signal?.removeEventListener('abort', abort)
   lane.running++
   let released = false
   resolve(() => {
    if (released) return
    released = true; lane.running--
    lane.queue.shift()?.()
   })
  }
  if (signal?.aborted) { abort(); return }
  if (lane.running < lane.limit) { admit(); return }
  if (lane.queue.length >= 32) { reject(createError({ statusCode: 503, statusMessage: 'Pitbox is busy, try again' })); return }
  lane.queue.push(admit)
  signal?.addEventListener('abort', abort, { once: true })
 })
}
