import { uniqueWarnings } from '#shared/actionError'

const scanReasons = {
  'scan-missing': 'have no security scan yet',
  'scan-stale': 'have changed since their last security scan'
}

export function actionWarnings(warnings: unknown[]): unknown[] {
  const scans = new Map<keyof typeof scanReasons, Set<string>>()
  const other = warnings.filter(warning => {
    const detail = warning as { type?: string; skill?: string } | null
    const type = detail?.type
    if (type !== 'scan-missing' && type !== 'scan-stale') return true
    const skills = scans.get(type) ?? new Set<string>()
    if (detail?.skill) skills.add(detail.skill)
    scans.set(type, skills)
    return false
  })
  return [...uniqueWarnings(other), ...Array.from(scans, ([type, skills]) => ({
    message: skills.size === 1
      ? `${[...skills][0]} ${type === 'scan-missing' ? 'has no security scan yet' : 'has changed since its last security scan'}. Scan it before the next installation.`
      : `${[...skills].join(', ') || 'Some Skills'} ${scanReasons[type]}. Scan them before the next installation.`
  }))]
}
