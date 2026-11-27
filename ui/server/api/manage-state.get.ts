import { isSkillName } from '#shared/constants'
import { localOnly, auditForManage, auditSnapshotInvalidated } from '../utils/pitbox'

// This display snapshot is never used to authorize writes. Preview and execute
// still re-check the current copies through the CLI.
export default defineEventHandler(async event => {
  localOnly(event)
  const query = getQuery(event)
  const names = typeof query.names === 'string' ? query.names.split(',') : []
  if (query.names !== undefined && (!names.length || names.length > 100 || !names.every(isSkillName))) throw createError({ statusCode: 400, statusMessage: 'Invalid Skill selection' })
  const pack = query.pack === '1' && names.length > 0
  const data = await auditForManage(pack || query.refresh === '1')
  if (auditSnapshotInvalidated(data.started)) throw createError({ statusCode: 503, statusMessage: 'Workspace changed during the check. Retry to verify current installations.' })
  if (!Array.isArray(data?.install_targets) || !Array.isArray(data?.skills)) throw createError({ statusCode: 502, statusMessage: 'Install target audit unavailable' })
  const warnings: Array<{ code: string; skill: string; message: string; hint: string }> = []
  const skills = data.skills
    .filter((skill: { name: string }) => !names.length || names.includes(skill.name))
    .flatMap(({ name, status, registry, targets }: Record<string, any>) => {
      const off = registry?.enabled === false ? name : registry?.blocked_by_off
      if (pack && off) {
        warnings.push({
          code: 'off-skill',
          skill: name,
          message: `${name} is excluded because ${off === name ? 'it' : off} is Off.`,
          hint: `Open ${off} and choose Turn on, then review the Pack again.`
        })
        return []
      }
      return [{ name, status, registry: { lifecycle: registry?.lifecycle, targets: registry?.targets }, targets }]
    })
  return {
    ...(pack ? { warnings } : {}),
    install_targets: data.install_targets.map(({ id, label, destination, available, visible_to, linked_to }: Record<string, unknown>) => ({ id, label, destination, available, visible_to, linked_to })),
    skills
  }
})
