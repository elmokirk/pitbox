import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { cli, isolatedCli, writeSkill } from '../../../tests/fixtures/isolated-cli.mjs'

it('the actual offline CLI still refuses a member conflict after a fresh root name', () => {
  const fixture = isolatedCli()
  try {
    fixture.apply(['init', fixture.root])
    const existing = path.join(fixture.base, 'existing')
    writeSkill(existing, 'existing-tool');fixture.apply(['ingest-from', existing])
    const bundle = path.join(fixture.base, 'bundle')
    writeSkill(bundle, 'new-library');writeSkill(path.join(bundle, 'member'), 'existing-tool')
    const registry = fs.readFileSync(path.join(fixture.root, 'registry/skills.yaml'))
    const result = spawnSync(process.execPath, [cli, 'ingest-from', bundle, '--rename', 'fresh-library', '--require-plan', '--json'], { cwd: fixture.base, env: fixture.env, encoding: 'utf8', timeout: 15000 })
    expect(result.status, result.stderr).toBe(1)
    const body = JSON.parse(result.stdout)
    expect(body.errors[0].code).toBe('all-collided')
    expect(body.data.conflicts).toMatchObject({ unit_count: 1, name_count: 1, items: [{ unit_name: 'fresh-library', name: 'existing-tool', existing_name: 'existing-tool', role: 'member' }] })
    expect(body.actions).toEqual([])
    expect(fs.readFileSync(path.join(fixture.root, 'registry/skills.yaml'))).toEqual(registry)
    expect(fs.existsSync(path.join(fixture.root, 'skills/in-progress/knowledge/fresh-library'))).toBe(false)
  } finally { fixture.cleanup() }
}, 20000)
