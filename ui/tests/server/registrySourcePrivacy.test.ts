// S4: the UI registry payload carries opaque Source keys and short labels, never a local path.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { writeSkill } from '../../../tests/fixtures/isolated-cli.mjs'
import { buildZip } from '../../../tests/fixtures/zip.mjs'
import { workspace } from '../../../tests/contracts/fixture.mjs'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('serves folder and archive Sources without local paths in source_id or source_label', async () => {
  const f = workspace({ shared: true })
  try {
    writeSkill(path.join(f.base, 'dir-a', 'folder-one'), 'folder-one')
    f.apply(['add', path.join(f.base, 'dir-a'), '--skill', 'folder-one'])
    fs.writeFileSync(path.join(f.base, 'skills.zip'), buildZip([{ name: 'SKILL.md', data: '---\nname: zip-one\ndescription: Synthetic archive\n---\n' }]))
    f.apply(['add', path.join(f.base, 'skills.zip')])
    for (const [key, value] of Object.entries(f.env)) if (typeof value === 'string') vi.stubEnv(key, value)
    vi.stubGlobal('createError', (options: { statusMessage: string }) => Object.assign(new Error(options.statusMessage), options))
    vi.resetModules()
    const { registry } = await import('../../server/utils/pitbox')
    const { skills } = await registry(true)
    const fields = skills.filter(skill => ['folder-one', 'zip-one'].includes(skill.name)).flatMap(skill => [skill.source_id, skill.source_label])
    expect(fields).toEqual([expect.stringMatching(/^folder:[0-9a-f]{16}$/), 'dir-a', expect.stringMatching(/^archive:[0-9a-f]{16}$/), 'skills.zip'])
    expect(JSON.stringify(skills.map(skill => [skill.source_id, skill.source_label])).replaceAll('\\\\', '/')).not.toContain(f.base.replaceAll('\\', '/'))
  } finally { f.cleanup() }
}, 120_000)
