import { readFileSync, statSync } from 'node:fs'
import { assertUnlinkedPath } from '../../../scripts/lib/copy-diff.mjs'
import { isSkillName } from '#shared/constants'
import { localOnly, runSkillctl, PATHS, auditSnapshotInvalidated } from '../utils/pitbox'

// This display snapshot is never used to authorize writes. Preview and execute
// still re-check the current copies through the CLI.
export default defineEventHandler(async event => {
  localOnly(event)
  const query = getQuery(event)
  const names = typeof query.names === 'string' ? query.names.split(',') : []
  if (query.names !== undefined && (!names.length || names.length > 100 || !names.every(isSkillName))) throw createError({ statusCode: 400, statusMessage: 'Invalid Skill selection' })
  let data
  if (query.refresh !== '1') {
    try {
      const file = PATHS.harnessAudit()
      assertUnlinkedPath(file)
      if (statSync(file).size > 4 * 1024 * 1024) throw new Error('Audit snapshot exceeds display limit')
      const stored = JSON.parse(readFileSync(file, 'utf8'))
      const age = Date.now() - Date.parse(stored.generated)
      if (typeof stored.started === 'string' && Date.parse(stored.started) <= Date.parse(stored.generated) && !auditSnapshotInvalidated(stored.started) && age >= 0 && age < 5 * 60_000 && Array.isArray(stored.install_targets) && Array.isArray(stored.skills)) data = stored
    } catch { /* Missing, unsafe or invalid snapshot: request a current audit. */ }
  }
  if (!data) ({ data } = await runSkillctl(['harness', 'audit', '--json']))
  if (!Array.isArray(data?.install_targets) || !Array.isArray(data?.skills)) throw createError({ statusCode: 502, statusMessage: 'Install target audit unavailable' })
  return {
    install_targets: data.install_targets.map(({ id, label, destination, available, visible_to, linked_to }: Record<string, unknown>) => ({ id, label, destination, available, visible_to, linked_to })),
    skills: data.skills.filter((skill: { name: string }) => !names.length || names.includes(skill.name)).map(({ name, status, registry, targets }: Record<string, any>) => ({ name, status, registry: { lifecycle: registry?.lifecycle, targets: registry?.targets }, targets }))
  }
})
