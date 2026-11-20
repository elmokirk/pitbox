import type { ImportRow } from './adoptionResults'
const KEY = 'pitbox:import:high:v1'
const MAX = 65536
const ID = /^[a-f0-9]{64}$/
function compact(value: Record<string, ImportRow>) {
  return Object.entries(value).filter(([id, row]) => ID.test(id) && Number.isFinite(row?.summary?.high) && row.summary.high! > 0)
    .slice(-500).map(([source_id, row]) => ({ source_id, high: row.summary.high!, label: String(row.reason || 'High finding').slice(0, 120) }))
}
export function loadHighMemory(): Record<string, ImportRow> {
  try {
    const raw = sessionStorage.getItem(KEY) || '[]'
    if (raw.length > MAX || new TextEncoder().encode(raw).length > MAX) return {}
    const rows = JSON.parse(raw)
    if (!Array.isArray(rows) || rows.length > 500) return {}
    if (!rows.every(r => r && typeof r === 'object' && ID.test(r.source_id) && typeof r.source_id === 'string' && Number.isFinite(r.high) && r.high > 0 && typeof r.label === 'string' && r.label.length <= 120)) return {}
    return Object.fromEntries(rows.map(r => [r.source_id, { name: '', status: 'High', reason: r.label, summary: { high: r.high }, findings: [] }]))
  } catch { return {} }
}
export function saveHighMemory(value: Record<string, ImportRow>) {
  try {
    const rows = compact(value)
    while (rows.length) {
      const raw = JSON.stringify(rows)
      if (raw.length <= MAX && new TextEncoder().encode(raw).length <= MAX) {
        try { sessionStorage.setItem(KEY, raw); return } catch { /* prune oldest */ }
      }
      rows.shift()
    }
    try { sessionStorage.removeItem(KEY) } catch { /* unavailable storage */ }
  } catch { /* caution remains in session state */ }
}
