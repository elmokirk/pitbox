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
