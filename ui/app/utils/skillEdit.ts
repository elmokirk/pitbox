export function confirmDiscard(dirty: boolean, ask: (message: string) => boolean = message => window.confirm(message)) {
  return !dirty || ask('Discard your unsaved changes?')
}
export function installedEditTargets(values: unknown): string[] {
  const known = ['agents', 'claude-code', 'pi', 'opencode', 'cursor', 'github-copilot']
  return Array.isArray(values) ? [...new Set(values.filter((value): value is string => typeof value === 'string' && known.includes(value)))] : []
}
