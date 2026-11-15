import type { ChildProcess } from 'node:child_process'

// Test-only ownership: a timeout does not cancel bridge promises or children.
export function createProcessOwner() {
  const children = new Map<ChildProcess, Promise<void>>()
  const tasks = new Set<Promise<void>>()
  const releases: Array<() => void> = []
  let closing = false
  return {
    spawn(start: () => ChildProcess) {
      if (closing) throw new Error('CLI fixture is closing')
      const child = start()
      const closed = new Promise<void>(resolve => child.once('close', () => { children.delete(child); resolve() }))
      children.set(child, closed)
      return child
    },
    track<T>(task: Promise<T>): Promise<T> {
      // Observe immediately, but return the ORIGINAL promise. Assertions still
      // receive its rejection; only teardown waits on the settled observer.
      const settled = task.then(() => { tasks.delete(settled) }, () => { tasks.delete(settled) })
      tasks.add(settled)
      return task
    },
    onClose(release: () => void) { releases.push(release) },
    async close() {
      closing = true
      for (const release of releases.splice(0)) release()
      const closed = [...children.values()]
      for (const child of children.keys()) child.kill()
      await Promise.all(closed)
      // Settling an owned task may resume another owned continuation. New
      // child starts are fenced above until all those tasks have drained.
      while (tasks.size) await Promise.all([...tasks])
    }
  }
}
