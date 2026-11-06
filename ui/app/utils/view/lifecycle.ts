export const LIFECYCLE_LABELS: Record<string, string> = {
  active: 'Active',
  'in-progress': 'Staged for review',
  deprecated: 'Retired'
}

export function lifecycleLabel(lifecycle = '') {
  return LIFECYCLE_LABELS[lifecycle] || lifecycle
}

// Blue = waiting for your review, not warning yellow; yellow stays reserved for drift.
export const LIFECYCLE_COLORS: Record<string, 'success' | 'info' | 'error'> = { active: 'success', 'in-progress': 'info', deprecated: 'error' }

export const LIFECYCLE_HINTS: Record<string, string> = {
  active: 'Ready to use. You can install it in your agents.',
  'in-progress': 'In your workspace, waiting for your review. Activate it before installing it anywhere new; copies that were already installed stay as they are. Turned-off Skills return here.',
  deprecated: 'Manually marked deprecated. Pitbox keeps the files and blocks new installs. Turn off returns an Active Skill to Staged for review instead.'
}

export const lifecycleColor = (lifecycle = '') => LIFECYCLE_COLORS[lifecycle] || 'neutral'
export const lifecycleHint = (lifecycle = '') => LIFECYCLE_HINTS[lifecycle] || ''

// Plain names for `pitbox harness audit` statuses; the CLI and JSON keep the raw values.
export const AUDIT_STATUS_LABELS: Record<string, string> = {
  consistent: 'In sync',
  partial: 'Partly installed',
  drifted: 'Changed outside Pitbox',
  stale: 'Older copy installed',
  ungoverned: 'Not in your workspace yet',
  'renamed-away': 'Possibly renamed',
  'registry-only': 'Only in your workspace',
  'legacy-only': 'Old install location only',
  'broken-link': 'Broken link',
  'invalid-install': 'Invalid install'
}

export function auditStatusLabel(status = '') {
  return AUDIT_STATUS_LABELS[status] || status
}
