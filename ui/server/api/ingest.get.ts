import { promises as fs } from 'node:fs'
import path from 'node:path'
import { importedUploads, localOnly, PATHS, registry } from '../utils/pitbox'
export default defineEventHandler(async event => {
  localOnly(event)
  const dir = PATHS.ingestRaw()
  const imported = await importedUploads((await registry()).skills)
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return []; throw error })
  const items = await Promise.all(entries.filter(e => e.name !== '.gitkeep' && !e.isSymbolicLink()).map(async e => {
    if (!e.isFile()) return { name: e.name, size: -1, isDir: e.isDirectory() }
    // A file can vanish between readdir and stat; skip it instead of failing the whole listing.
    const stat = await fs.stat(path.join(dir, e.name)).catch(() => null)
    return stat && { name: e.name, size: stat.size, isDir: false, importedAs: imported[e.name] || [] }
  }))
  return { raw: items.filter(item => item !== null).sort((a, b) => a.name.localeCompare(b.name)) }
})
