import { localOnly, WORKSPACE, PACKAGE_ROOT } from '../../utils/pitbox'
import { probeAgentServer } from '../../utils/agentConnection'

// Share concurrent checks; never spawn one process per parallel browser request.
let pending: ReturnType<typeof probeAgentServer> | undefined
export default defineEventHandler(async event => {
  localOnly(event, true)
  const body = await readBody(event)
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) throw createError({ statusCode: 400, statusMessage: 'Probe accepts an empty JSON object only' })
  if (!WORKSPACE) throw createError({ statusCode: 503, statusMessage: 'Start with pitbox ui from your workspace' })
  if (!pending) pending = probeAgentServer(WORKSPACE, PACKAGE_ROOT).finally(() => { pending = undefined })
  return await pending
})
