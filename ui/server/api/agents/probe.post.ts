import { localOnly, WORKSPACE, PACKAGE_ROOT } from '../../utils/pitbox'
import { blockedProbe, probeAgentServer } from '../../utils/agentConnection'

let pending: ReturnType<typeof probeAgentServer> | undefined
export default defineEventHandler(async event => {
  localOnly(event, true)
  if (!/^application\/json(?:;|$)/i.test(getRequestHeader(event, 'content-type') ?? '')) {
    setResponseStatus(event, 415)
    return blockedProbe('agent-probe-content-type', 'The probe requires JSON.', 'Run Check local server from Connect agents.')
  }
  const body = await readBody(event).catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) {
    setResponseStatus(event, 400)
    return blockedProbe('agent-probe-invalid-body', 'The probe accepts an empty JSON object only.', 'Run Check local server from Connect agents.')
  }
  if (!WORKSPACE) {
    setResponseStatus(event, 503)
    return blockedProbe('agent-probe-no-workspace', 'The local app has no workspace.', 'Start pitbox ui from your workspace and check again.')
  }
  if (!pending) {
    pending = probeAgentServer(WORKSPACE, PACKAGE_ROOT)
      .catch(() => blockedProbe('agent-probe-start', 'The local Pitbox server could not start.'))
      .finally(() => { pending = undefined })
  }
  return await pending
})
