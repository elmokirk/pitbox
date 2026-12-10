import type { RegistrySkill } from '#shared/types/pitbox'

export function sourceLayerLabel(layer: unknown): string {
  switch (layer) {
    case 'internal': return 'Internal'
    case 'official': return 'Official'
    case 'external': return 'External'
    default: return 'Unclassified source'
  }
}

/** Only recorded HTTP origin URLs become links. Local paths and URL secrets stay hidden. */
export function skillSource(skill: Pick<RegistrySkill, 'name' | 'origin' | 'origin_url'>): { label: string; repository?: string; href?: string } {
  let url: URL | undefined
  try {
    if (skill.origin_url && skill.origin_url.length <= 2048) {
      const parsed = new URL(skill.origin_url)
      if (['https:', 'http:'].includes(parsed.protocol)) url = parsed
    }
  } catch { /* A missing/invalid recorded URL does not establish repository provenance. */ }
  const kind = skill.origin === 'zip' ? 'ZIP archive' : skill.origin === 'harness-adoption' ? 'Local copy' : skill.origin === 'directory' ? 'Local folder' : 'Source'
  if (url) {
    const parts = url.pathname.split('/').filter(Boolean)
    const github = ['github.com', 'www.github.com'].includes(url.hostname) && parts.length >= 2
    const pathname = github ? `/${parts.slice(0, 2).join('/').replace(/\.git$/i, '')}` : url.pathname.replace(/\/$/, '')
    const host = url.hostname === 'www.github.com' ? 'github.com' : url.host
    const repository = `${host}${pathname}`
    const label = github && kind === 'Source' ? 'Repository' : kind
    return { label: `${label} · ${repository}`, repository, href: `${url.protocol}//${host}${pathname}` }
  }
  if (skill.origin === 'zip') return { label: 'ZIP archive' }
  if (skill.origin === 'harness-adoption' || skill.origin === 'directory') return { label: `${kind} · repository unknown` }
  if (skill.origin === 'github') return { label: 'Repository · URL not recorded' }
  return { label: 'Source not recorded' }
}

export function filterBySource<T extends RegistrySkill>(rows: T[], query: string): T[] {
  const text = query.trim().toLowerCase()
  return text ? rows.filter(row => skillSource(row).label.toLowerCase().includes(text)) : rows
}
