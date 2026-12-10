export const LIFECYCLE_LABELS: Record<string, string> = {
  active: 'Active',
  'inbox': 'Inbox',
  deprecated: 'Retired'
}

export function lifecycleLabel(lifecycle = '', enabled = true) {
  if (lifecycle === 'active' && enabled === false) return 'Off'
  return LIFECYCLE_LABELS[lifecycle] || lifecycle
}

// Blue = waiting for your review, not warning yellow; yellow stays reserved for drift.
export const LIFECYCLE_COLORS: Record<string, 'success' | 'info' | 'error'> = { active: 'success', 'inbox': 'info', deprecated: 'error' }

export const LIFECYCLE_HINTS: Record<string, string> = {
  active: 'Ready to use. You can install it in your agents.',
  'inbox': 'In your workspace, waiting for your review. Activate it before installing it anywhere new; copies that were already installed stay as they are.',
  deprecated: 'Pitbox keeps the files and blocks new installs.'
}

export const lifecycleColor = (lifecycle = '') => LIFECYCLE_COLORS[lifecycle] || 'neutral'
export const lifecycleHint = (lifecycle = '') => LIFECYCLE_HINTS[lifecycle] || ''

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
