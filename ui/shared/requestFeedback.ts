export function requesterLabel(value: unknown) {
  const id = typeof value === 'string' ? value : 'Unknown agent'
  return ({ 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode', 'mcp-agent': 'MCP agent' } as Record<string, string>)[id] || id
}
/** install-source asks for a whole GitHub Source; every other action names one Skill. */
export function requestActionLabel(action: unknown) {
  return action === 'install-source' ? 'Install Source' : String(action ?? '')
}
export function decisionNextStep(status: unknown, action?: unknown) {
  if (status === 'approved' && action === 'install-source') return 'Your approval ran the reviewed installation of this Source.'
  if (status === 'approved' && action === 'propose') return 'Reviewed files applied to the workspace. New Skills are staged; existing Skills keep their lifecycle. Review installed copies under Installations.'
  return status === 'approved' ? 'Review and run the approved action manually. Approval records your decision only; nothing is installed or activated automatically.' : 'No action will run. The request was denied; the agent can submit a revised request.'
}

/** Approval records a decision; this intent always requires a fresh action preview. */
export function requestFollowUp(request: import('./types/pitbox').RequestSummary): { label: string; intent: import('./types/pitbox').ActionIntent } | null {
  if (request.status !== 'approved') return null
  if (request.action === 'activate') return { label: 'Review activation', intent: { kind: 'activate', name: request.skill } }
  if (request.action === 'deactivate') return { label: 'Review removal', intent: { kind: 'deactivate', names: [request.skill] } }
  if (request.action === 'remove') return { label: 'Review removal from workspace', intent: { kind: 'remove', names: [request.skill] } }
  if (!request.targets?.length) return request.action === 'sync' ? { label: 'Review installation', intent: { kind: 'manageInstall', names: [request.skill], targets: [] } } : null
  if (request.action === 'sync') return { label: 'Review installation', intent: { kind: 'manageInstall', names: [request.skill], targets: [...request.targets] } }
  if (request.action === 'unsync') return { label: 'Review removal', intent: { kind: 'manageRemove', names: [request.skill], targets: [...request.targets] } }
  return null
}
