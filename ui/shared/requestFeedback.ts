export function requesterLabel(value: unknown) {
  const id = typeof value === 'string' ? value : 'Unknown agent'
  return ({ 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode', 'mcp-agent': 'MCP agent' } as Record<string, string>)[id] || id
}
/** install-source asks for a whole GitHub Source; every other action names one Skill. */
export function requestActionLabel(action: unknown) {
  return action === 'install-source' ? 'Install Source' : String(action ?? '')
}
// installed: the CLI's count after an approval in this run (request.installed of data.items), when known.
export function decisionNextStep(status: unknown, action?: unknown, completed?: unknown, installed?: { done: number; total: number }) {
  if (status === 'approved' && action === 'install-source') {
    if (completed === true) return 'Your approval ran the reviewed installation of this Source.'
    return installed
      ? `Installed ${installed.done} of ${installed.total} Skills from this Source. The others did not install; see the results.`
      : 'Only part of this Source was installed. Check its Skills before the agent requests it again.'
  }
  if (status === 'approved' && action === 'propose') return 'Reviewed files applied to the workspace. New Skills are staged; existing Skills keep their lifecycle. Review installed copies under Installations.'
  if (status === 'approved') return completed === true ? 'Your approval applied the reviewed change.'
    : 'Approved without applying the change. Review and run it now.'
  return 'No action will run. The request was denied; the agent can submit a revised request.'
}

/** Approval applies the change. Only a request approved without applying it (Pitbox 0.1.0) still needs this review. */
export function requestFollowUp(request: import('./types/pitbox').RequestSummary): { label: string; intent: import('./types/pitbox').ActionIntent } | null {
  if (request.status !== 'approved' || request.completed === true) return null
  if (request.action === 'activate') return { label: 'Review activation', intent: { kind: 'activate', name: request.skill } }
  if (request.action === 'deactivate') return { label: 'Review removal', intent: { kind: 'deactivate', names: [request.skill] } }
  if (request.action === 'remove') return { label: 'Review removal from workspace', intent: { kind: 'remove', names: [request.skill] } }
  if (!request.targets?.length) return request.action === 'sync' ? { label: 'Review installation', intent: { kind: 'manageInstall', names: [request.skill], targets: [] } } : null
  if (request.action === 'sync') return { label: 'Review installation', intent: { kind: 'manageInstall', names: [request.skill], targets: [...request.targets] } }
  if (request.action === 'unsync') return { label: 'Review removal', intent: { kind: 'manageRemove', names: [request.skill], targets: [...request.targets] } }
  return null
}

/** The decision badge: a partly installed Source is a warning, never a green "Approved". */
export function decisionBadge(request: { status?: string; action?: string; completed?: boolean }) {
  if (request.status !== 'approved') return { label: 'Denied', color: 'neutral' as const }
  if (request.completed === true) return { label: 'Done', color: 'success' as const }
  return request.action === 'install-source' ? { label: 'Partly installed', color: 'warning' as const }
    : { label: 'Approved', color: 'success' as const }
}
