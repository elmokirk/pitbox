export interface SkillBundleFile {
  path: string
  kind: 'file' | 'blocked'
  size: number
  reason?: string
}

export interface SkillFileTreeRow {
  path: string
  label: string
  kind: 'folder' | 'file' | 'blocked'
  depth: number
  ancestors: string[]
  size?: number
  reason?: string
}

function safePath(path: string): boolean {
  // Bundle paths are already normalized by the API. Never turn a URI into a path.
  // eslint-disable-next-line no-control-regex
  return Boolean(path) && !/[\u0000-\u001f\u007f\\:?#]/u.test(path) && !path.startsWith('/')
    && path.split('/').every(part => Boolean(part) && part !== '.' && part !== '..')
}

/** Preorder rows keep real folder ancestry, with folders before sibling files. */
export function buildSkillFileTree(files: readonly SkillBundleFile[]): SkillFileTreeRow[] {
  const children = new Map<string, Map<string, SkillFileTreeRow>>([['', new Map()]])
  const rejected: SkillFileTreeRow[] = []
  for (const file of files) {
    if (!safePath(file.path)) {
      rejected.push({ ...file, kind: 'blocked', label: file.path, depth: 0, ancestors: [], reason: file.reason || 'Unsafe bundle-relative path' })
      continue
    }
    const parts = file.path.split('/')
    const ancestors: string[] = []
    for (let depth = 0; depth < parts.length; depth++) {
      const path = parts.slice(0, depth + 1).join('/')
      const parent = ancestors.at(-1) || ''
      const folder = depth < parts.length - 1
      if (!children.has(parent)) children.set(parent, new Map())
      children.get(parent)!.set(path, {
        ...(folder ? {} : file), path, label: parts[depth]!,
        kind: folder ? 'folder' : file.kind, depth, ancestors: [...ancestors]
      })
      if (folder) { if (!children.has(path)) children.set(path, new Map()); ancestors.push(path) }
    }
  }
  const rows: SkillFileTreeRow[] = []
  function flatten(parent: string) {
    const siblings = [...(children.get(parent)?.values() || [])].sort((a, b) =>
      Number(b.kind === 'folder') - Number(a.kind === 'folder') || a.label.localeCompare(b.label))
    for (const row of siblings) { rows.push(row); if (row.kind === 'folder') flatten(row.path) }
  }
  flatten('')
  return [...rows, ...rejected]
}

/** Resolve one Markdown destination inside the bundle; traversal above its root fails. */
export function resolveSkillMarkdownLink(currentFile: string, href: string): string | null {
  if (!safePath(currentFile) || /%25/i.test(href)) return null
  let decoded: string
  try { decoded = decodeURIComponent(href) } catch { return null }
  // eslint-disable-next-line no-control-regex
  if (!decoded || /[\u0000-\u001f\u007f\\:]/u.test(decoded) || decoded.startsWith('/')) return null
  const path = decoded.split('#')[0]!
  if (!path || path.includes('?')) return null
  const parts = currentFile.split('/').slice(0, -1)
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') { if (!parts.length) return null; parts.pop() }
    else parts.push(part)
  }
  const resolved = parts.join('/')
  return safePath(resolved) ? resolved : null
}
