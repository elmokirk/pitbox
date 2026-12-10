import { spawn } from 'node:child_process'
import path from 'node:path'
import { uiErrorBody } from './uiError'

export type AgentClient = 'codex' | 'opencode' | 'claude-code'
export type ConnectError = { code: string; source: string; message: string; hint: string }
export type BlockedProbe = { server: 'blocked'; clientConnection: 'unknown'; error: ConnectError }
export type ProbeResult = BlockedProbe | { server: 'ready'; clientConnection: 'unknown'; toolCount: number }

export function blockedProbe(code: string, message: string, hint = 'Run pitbox doctor in your workspace, then check again.'): BlockedProbe {
  return uiErrorBody({ server: 'blocked', clientConnection: 'unknown', error: { code, source: 'Local Pitbox server', message, hint } })
}

export const CLIENT_LABELS: Record<AgentClient, string> = {
  codex: 'Codex',
  opencode: 'OpenCode',
  'claude-code': 'Claude Code'
}

const SERVER_PATH = '<pitbox-package>/scripts/mcp-server.mjs'
const SERVER_ENV = { PITBOX_ROOT: '<pitbox-workspace>' }

const EXAMPLE_CONFIGS: Record<AgentClient, string> = {
  codex: `[mcp_servers.pitbox]\ncommand = "node"\nargs = ["${SERVER_PATH}"]\n\n[mcp_servers.pitbox.env]\n`
    + Object.entries(SERVER_ENV).map(([key, value]) => `${key} = "${value}"`).join('\n'),
  opencode: JSON.stringify({
    mcp: { pitbox: { type: 'local', command: ['node', SERVER_PATH], environment: SERVER_ENV, enabled: true } }
  }, null, 2),
  'claude-code': JSON.stringify({
    mcpServers: { pitbox: { type: 'stdio', command: 'node', args: [SERVER_PATH], env: SERVER_ENV } }
  }, null, 2)
}

export function genericStdioConfig() {
  return JSON.stringify({ mcpServers: { pitbox: {
    type: 'stdio', command: 'node', args: [SERVER_PATH], env: SERVER_ENV
  } } }, null, 2)
}

export function connectInstructions(client: AgentClient) {
  const oneLiner = `pitbox connect ${client} --json`
  return {
    client,
    label: CLIENT_LABELS[client],
    oneLiner,
    applyCommand: `pitbox connect ${client} --yes --json`,
    agentPrompt: `Run ${oneLiner} in the client project, show its plan and obtain the owner's confirmation before running pitbox connect ${client} --yes --json. Do not install Skills or publish anything.`,
    exampleFormat: client === 'codex' ? 'TOML' : 'JSON',
    exampleJson: EXAMPLE_CONFIGS[client]
  }
}

export function probeAgentServer(root: string, packageRoot = root): Promise<ProbeResult> {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(packageRoot, 'scripts', 'mcp-server.mjs')], {
      cwd: root, shell: false, windowsHide: true,
      env: { ...process.env, PITBOX_ROOT: root },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let done = false, outputBytes = 0, diagnosticBytes = 0, buffer = '', initialized = false
    const finish = (result: ProbeResult) => {
      if (done) return
      done = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      child.stdin.destroy()
      child.stdout.destroy()
      child.stderr.destroy()
      resolve(result)
    }
    const blocked = (code: string, message: string) => finish(blockedProbe(`agent-probe-${code}`, message))
    const timer = setTimeout(() => blocked('timeout', 'Server probe timed out (5 seconds).'), 5000)
    const send = (message: object) => child.stdin.write(JSON.stringify(message) + '\n')
    child.on('error', () => blocked('start', 'Local MCP server could not start.'))
    child.on('close', () => blocked('exit', 'Local MCP server exited before completing the probe.'))
    child.stdin.on('error', () => blocked('io', 'Local MCP server input closed.'))
    child.stdout.on('error', () => blocked('io', 'Local MCP server output closed.'))
    child.stderr.on('error', () => blocked('io', 'Local MCP server diagnostics closed.'))
    child.stderr.on('data', (chunk: Buffer) => {
      diagnosticBytes += chunk.length
      if (diagnosticBytes > 16 * 1024) blocked('limit', 'Server diagnostic limit exceeded.')
    })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (done) return
      outputBytes += Buffer.byteLength(chunk)
      if (outputBytes > 64 * 1024) { blocked('limit', 'Server output limit exceeded.'); return }
      buffer += chunk
      let newline: number
      while (!done && (newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        let message
        try { message = JSON.parse(line) } catch { blocked('protocol', 'Malformed server response.'); return }
        if (!message || message.jsonrpc !== '2.0' || message.error || message.id !== (initialized ? 2 : 1) || !message.result) { blocked('protocol', 'Unexpected server response.'); return }
        if (!initialized) {
          if (message.result.protocolVersion !== '2024-11-05' || !message.result.capabilities?.tools || typeof message.result.serverInfo?.name !== 'string') { blocked('protocol', 'Invalid server handshake.'); return }
          initialized = true
          send({ jsonrpc: '2.0', method: 'notifications/initialized' })
          send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
        } else {
          const tools = message.result.tools
          if (!Array.isArray(tools) || !tools.length || tools.length > 100 || tools.some((tool: { name?: string; inputSchema?: { type?: string } } | null) => !tool || typeof tool.name !== 'string' || tool.name.length > 128 || tool.inputSchema?.type !== 'object')) { blocked('protocol', 'Invalid server tool list.'); return }
          finish({ server: 'ready', clientConnection: 'unknown', toolCount: tools.length })
        }
      }
    })
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'pitbox-local-probe', version: '1' } } })
  })
}
