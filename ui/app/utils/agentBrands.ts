// Asset provenance and fallback policy: docs/site/reference/agent-brand-assets.md.
export interface AgentBrand {
  description?: string
  icon: string
  label: string
  /** Shorter visible name for narrow column headings; `label` stays the accessible name. */
  short?: string
  /** Pitbox-supported readers of a shared folder; also matches the CLI label `<path> (<readers>)`. */
  readers?: string
  monogram: string
  color: string
  iconLabel: string
}

// Other agents that read ~/.agents/skills according to their own docs (checked 2026-12-04).
// Re-check the sources before changing this list: docs/site/how-to/install-targets.md.
export const generalFolderReaders = 'Also read by Amp, Gemini CLI, GitHub Copilot CLI, Goose, Junie, Kimi Code CLI, Kiro CLI (3.7.1 and later), Roo Code, Warp, Windsurf and Zed, according to their docs (checked 2026-12-04).'

export const agentBrands: Record<string, AgentBrand> = {
  agents: { icon: 'i-lucide-bot', label: 'General agents', short: 'Agents', readers: 'Codex, Grok Build, OpenCode, Pi', description: `Codex, Grok Build, OpenCode, Pi. ${generalFolderReaders}`, monogram: 'A', color: 'currentColor', iconLabel: 'General agents · shared Skills folder' },
  cursor: { icon: 'i-simple-icons-cursor', label: 'Grok Build', monogram: 'G', color: 'currentColor', iconLabel: 'Grok Build, formerly Cursor · Cursor logo, kept after the rename' },
  'claude-code': { icon: 'i-simple-icons-claude', label: 'Claude Code', short: 'Claude', monogram: 'C', color: 'currentColor', iconLabel: 'Claude Code · Claude mark' },
  'Codex (legacy folder)': { icon: 'i-simple-icons-openai', label: 'Codex (legacy folder)', monogram: 'X', color: 'currentColor', iconLabel: 'Codex · OpenAI parent-brand mark' },
  codex: { icon: 'i-simple-icons-openai', label: 'Codex', monogram: 'X', color: 'currentColor', iconLabel: 'Codex · OpenAI parent-brand mark' },
  opencode: { icon: 'i-simple-icons-opencode', label: 'OpenCode', monogram: 'O', color: 'currentColor', iconLabel: 'OpenCode mark' },
  pi: { icon: 'i-simple-icons-pi', label: 'Pi', monogram: 'P', color: 'currentColor', iconLabel: 'Pi mark' },
  hermes: { icon: 'i-pitbox-hermes-agent', label: 'Hermes', monogram: 'H', color: 'currentColor', iconLabel: 'Hermes Agent · Nous Research mark' },
}

function fallbackBrand(harnessId: string): AgentBrand {
  const first = (harnessId.trim()[0] || '?').toUpperCase()
  const label = harnessId.trim() ? harnessId : 'Unknown agent'
  return { icon: 'i-lucide-circle-dot', label, monogram: first, color: 'currentColor', iconLabel: `${label} · generic agent icon, not an official logo` }
}

export function brandFor(harnessId: string): AgentBrand {
  const id = targetId(harnessId)
  return Object.hasOwn(agentBrands, id) ? agentBrands[id]! : fallbackBrand(id)
}

export const targetPaths: Record<string, string> = {
  agents: '~/.agents/skills', 'claude-code': '~/.claude/skills', pi: '~/.pi/agent/skills',
  opencode: '~/.config/opencode/skills', cursor: '~/.cursor/skills'
}
export function targetId(value: string): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (text === 'codex-legacy') return 'Codex (legacy folder)'
  return Object.keys(agentBrands).find(id =>
    text === id || text === agentBrands[id]!.label ||
    (targetPaths[id] && (text === targetPaths[id] || text.startsWith(targetPaths[id] + ' (') || text === agentBrands[id]!.label + ' (' + targetPaths[id] + ')'))
  ) || text
}

export function changeCount(count: number, kind: 'install' | 'removal'): string {
  return `${kind === 'install' ? '+' : '-'}${count} ${kind}${count === 1 ? '' : 's'}`
}

// Longest variants first prevent a short name matching inside its CLI label.
const aliases = Object.keys(agentBrands).flatMap(id => {
  const label = agentBrands[id]!.label
  const path = targetPaths[id]
  const names = id === 'agents' ? [label] : [id, label]
  if (!path) return names
  const readers = agentBrands[id]!.readers
  return [...names, path, `${path} (${label})`, `${label} (${path})`, ...(readers ? [`${path} (${readers})`] : [])]
}).sort((a, b) => b.length - a.length)
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// "agents" in ordinary prose is generic, except in a raw target or "name -> agents".
const targetPattern = new RegExp(`(?<![\\w/.-])(${aliases.map(escapeRegex).join('|')}|(?<=-> )agents|agents(?=:))(?![\\w/-]|\\.[\\w])`, 'g')
export function targetTextParts(text: string): Array<{ text: string; target?: string }> {
  if (Object.hasOwn(agentBrands, targetId(text))) return [{ text, target: text }]
  const parts: Array<{ text: string; target?: string }> = []
  let start = 0
  for (const match of text.matchAll(targetPattern)) {
    if (match.index > start) parts.push({ text: text.slice(start, match.index) })
    parts.push({ text: match[0], target: match[0] })
    start = match.index + match[0].length
  }
  if (start < text.length) parts.push({ text: text.slice(start) })
  return parts
}

export function brandList(ids: string[]): AgentBrand[] {
  return ids.map(brandFor)
}

export function brandIconItems<T extends string>(ids: T[]) {
  return ids.map(value => {
    const brand = brandFor(value)
    return { value, label: brand.label, icon: brand.icon, ...(brand.description ? { description: brand.description } : {}) }
  })
}
