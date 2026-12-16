/** One way back after a destructive change, as the CLI reports it in data.restore[] (or data.items[].restore[]). */
export type RestoreStep = { origin: string; backup?: string; commit?: string; command: string }

const isStep = (value: unknown): value is RestoreStep => {
  const step = value as Record<string, unknown> | null
  return !!step && typeof step.origin === 'string' && typeof step.command === 'string'
    && (typeof step.backup === 'string' || typeof step.commit === 'string')
}

export function restoreSteps(data: unknown): RestoreStep[] {
  const record = data as { restore?: unknown; items?: Array<{ restore?: unknown }> } | null | undefined
  const lists = [record?.restore, ...(Array.isArray(record?.items) ? record.items.map(item => item?.restore) : [])]
  const steps = lists.flatMap(list => Array.isArray(list) ? list.filter(isStep) : [])
  return steps.filter((step, index) => steps.findIndex(other => other.command === step.command) === index)
}

/** The agent whose copy a backup holds, from the backup's name (<target>-<stamp>-<hex>); null for the workspace. */
export function restoreTarget(step: RestoreStep): string | null {
  const name = step.backup?.split(/[\\/]/).pop() || ''
  const target = /^([a-z0-9-]+?)-\d{14}-[0-9a-f]{6}$/.exec(name)?.[1]
  return target && target !== 'workspace' ? target : null
}

/** The visible label when no agent is named; folder paths stay in the tooltip (ui/DESIGN.md). */
export function restoreLabel(step: RestoreStep) {
  if (step.commit) return `Git commit ${step.commit.slice(0, 7)}`
  return /^(?:skills|registry)\//.test(step.origin.replace(/\\/g, '/')) ? 'Workspace copy' : 'Agent copy'
}

export function restoreDetail({ origin: from, backup, commit }: RestoreStep) {
  return backup ? `Saved from ${from} to ${backup}` : `Saved in Git commit ${commit} for ${from}`
}
