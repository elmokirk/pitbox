import { isSkillName } from '#shared/constants'
import { localOnly, auditForManage, auditSnapshotInvalidated } from '../utils/pitbox'

// This display snapshot is never used to authorize writes. Preview and execute
// still re-check the current copies through the CLI.
export default defineEventHandler(async event => {
  localOnly(event)
  const query = getQuery(event)
  const names = typeof query.names === 'string' ? query.names.split(',') : []
  if (query.names !== undefined && (!names.length || names.length > 100 || !names.every(isSkillName))) throw createError({ statusCode: 400, statusMessage: 'Invalid Skill selection' })
  const data = await auditForManage(query.refresh === '1')
  if (auditSnapshotInvalidated(data.started)) throw createError({ statusCode: 503, statusMessage: 'Workspace changed during the check. Retry to verify current installations.' })
  if (!Array.isArray(data?.install_targets) || !Array.isArray(data?.skills)) throw createError({ statusCode: 502, statusMessage: 'Install target audit unavailable' })
  return {
    install_targets: data.install_targets.map(({ id, label, destination, available, visible_to, linked_to }: Record<string, unknown>) => ({ id, label, destination, available, visible_to, linked_to })),
    skills: data.skills.filter((skill: { name: string }) => !names.length || names.includes(skill.name)).map(({ name, status, registry, targets }: Record<string, any>) => ({ name, status, registry: { lifecycle: registry?.lifecycle, targets: registry?.targets }, targets }))
  }
})
