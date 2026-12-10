export function severityColor(level: string): 'info' | 'warning' | 'error' | 'neutral' {
  switch (level.toLowerCase()) {
    case 'low': return 'info'
    case 'medium':
    case 'warning': return 'warning'
    case 'high':
    case 'critical': return 'error'
    default: return 'neutral'
  }
}

/** One spelling for High finding counts: "1 High finding", "2 High findings". */
export const highLabel = (count: number) => `${count} High ${count === 1 ? 'finding' : 'findings'}`
