import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { buildConnectPlan } from '../../scripts/lib/connect.mjs'
import { PACKAGE_DIR } from '../../scripts/lib/workspace.mjs'
import { connectInstructions } from '../server/utils/agentConnection'

it('matches the installed package command and workspace environment from buildConnectPlan', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pitbox-connect-example-')))
  try {
    const plan = buildConnectPlan(root, 'opencode', { cwd: root, env: { HOME: root, USERPROFILE: root } })
    const example = JSON.parse(connectInstructions('opencode').exampleJson).mcp.pitbox
    expect(example.command).toEqual(['node', '<pitbox-package>/scripts/mcp-server.mjs'])
    example.command[1] = path.join(PACKAGE_DIR, 'scripts', 'mcp-server.mjs')
    example.environment.PITBOX_ROOT = root
    expect(example).toEqual(plan.entry)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

it('never puts an unreleased-package claim or workspace-relative MCP script in the dialog', () => {
  const dir = new URL('../app/', import.meta.url)
  const files = fs.readdirSync(dir, { recursive: true }).filter(file => /\.(vue|ts)$/.test(String(file)))
  for (const file of files) expect(fs.readFileSync(new URL(String(file).replaceAll('\\', '/'), dir), 'utf8')).not.toContain('not released yet')
  for (const client of ['claude-code', 'codex', 'opencode'] as const) {
    const config = connectInstructions(client).exampleJson
    expect(config).toContain('<pitbox-package>')
    expect(config).not.toContain('<pitbox-workspace>/scripts')
    expect(config).toContain('PITBOX_ROOT')
  }
})
