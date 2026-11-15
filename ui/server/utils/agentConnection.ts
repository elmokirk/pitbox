import { spawn } from 'node:child_process'
import path from 'node:path'

export type AgentClient = 'codex' | 'opencode' | 'claude-code'
export type ProbeResult = { server: 'ready' | 'blocked'; clientConnection: 'unknown'; toolCount?: number; reason?: string }

// Example config bodies for the UI only. Real paths are resolved locally by
// `pitbox connect <client>`; this payload never contains machine paths.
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

// Local setup API only; displayed inside an explicit configuration disclosure.
export function genericStdioConfig(workspaceRoot: string, packageRoot: string) {
  return JSON.stringify({ mcpServers: { pitbox: {
    type: 'stdio', command: 'node', args: [path.join(packageRoot, 'scripts', 'mcp-server.mjs')], env: { PITBOX_ROOT: workspaceRoot }
  } } }, null, 2)
}

export function connectInstructions(client: AgentClient) {
  const oneLiner = `pitbox connect ${client} --json`
  return {
    client,
    label: CLIENT_LABELS[client],
    oneLiner,
    applyCommand: `pitbox connect ${client} --yes --json`,
    agentPrompt: `Verify pitbox --version first. If unavailable, install it with npm install -g pitbox, or npm link from a checkout. Run ${oneLiner} in the client project, show its plan and obtain the owner's confirmation before running pitbox connect ${client} --yes --json. Do not install Skills or publish anything.`,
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
    const blocked = (reason: string) => finish({ server: 'blocked', clientConnection: 'unknown', reason })
    const timer = setTimeout(() => blocked('Server probe timed out (5 seconds).'), 5000)
    const send = (message: object) => child.stdin.write(JSON.stringify(message) + '\n')
    child.on('error', () => blocked('Local MCP server could not start.'))
    child.on('close', () => blocked('Local MCP server exited before completing the probe.'))
    child.stdin.on('error', () => blocked('Local MCP server input closed.'))
    child.stdout.on('error', () => blocked('Local MCP server output closed.'))
    child.stderr.on('error', () => blocked('Local MCP server diagnostics closed.'))
    child.stderr.on('data', (chunk: Buffer) => {
      diagnosticBytes += chunk.length
      if (diagnosticBytes > 16 * 1024) blocked('Server diagnostic limit exceeded.')
    })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (done) return
      outputBytes += Buffer.byteLength(chunk)
      if (outputBytes > 64 * 1024) { blocked('Server output limit exceeded.'); return }
      buffer += chunk
      let newline: number
      while (!done && (newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        let message
        try { message = JSON.parse(line) } catch { blocked('Malformed server response.'); return }
        if (!message || message.jsonrpc !== '2.0' || message.error || message.id !== (initialized ? 2 : 1) || !message.result) { blocked('Unexpected server response.'); return }
        if (!initialized) {
          if (message.result.protocolVersion !== '2024-11-05' || !message.result.capabilities?.tools || typeof message.result.serverInfo?.name !== 'string') { blocked('Invalid server handshake.'); return }
          initialized = true
          send({ jsonrpc: '2.0', method: 'notifications/initialized' })
          send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
        } else {
          const tools = message.result.tools
          if (!Array.isArray(tools) || !tools.length || tools.length > 100 || tools.some((tool: { name?: string; inputSchema?: { type?: string } } | null) => !tool || typeof tool.name !== 'string' || tool.name.length > 128 || tool.inputSchema?.type !== 'object')) { blocked('Invalid server tool list.'); return }
          finish({ server: 'ready', clientConnection: 'unknown', toolCount: tools.length })
        }
      }
    })
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'pitbox-local-probe', version: '1' } } })
  })
}
