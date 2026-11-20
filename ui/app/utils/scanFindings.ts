export type SeverityFilter = 'high' | 'medium' | 'all'
const order: Record<string, number> = { high: 0, medium: 1, low: 2 }
export function readSeverityFilter(value: string | null): SeverityFilter {
  return value === 'medium' || value === 'all' ? value : 'high'
}
export function filterFindings<T extends { severity: string; file: string }>(findings: T[], filter: SeverityFilter): T[] {
  return findings.filter(f => order[f.severity]! <= (filter === 'high' ? 0 : filter === 'medium' ? 1 : 2))
    .sort((a, b) => order[a.severity]! - order[b.severity]! || a.file.localeCompare(b.file))
}
export function hiddenFindingCounts(summary: { high: number; medium: number; low: number }, filter: SeverityFilter) {
  return [filter === 'high' && summary.medium ? `${summary.medium} medium` : '', filter !== 'all' && summary.low ? `${summary.low} low` : ''].filter(Boolean).join(', ')
}
