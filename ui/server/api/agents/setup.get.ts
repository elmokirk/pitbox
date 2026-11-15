import { localOnly, WORKSPACE, PACKAGE_ROOT } from '../../utils/pitbox'
import { CLIENT_LABELS, connectInstructions, genericStdioConfig } from '../../utils/agentConnection'
import type { AgentClient } from '../../utils/agentConnection'

export default defineEventHandler(event => {
  localOnly(event)
  const clients = Object.fromEntries((Object.keys(CLIENT_LABELS) as AgentClient[]).map(client => [client, connectInstructions(client)]))
  return { clients: clients as Record<AgentClient, ReturnType<typeof connectInstructions>>, genericStdioJson: genericStdioConfig(WORKSPACE, PACKAGE_ROOT) }
})
