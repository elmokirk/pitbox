import { readOperationState } from '../../../scripts/lib/operations.mjs'
import { localOnly, queryValue, registry, skillScan, skillText, updatingSkillError } from '../utils/pitbox'
import { WORKSPACE } from '../utils/pitbox'
import { skillFile } from '../../../scripts/lib/skill-files.mjs'
import { parse as parseYaml } from 'yaml'
import { parseSkill } from '../../../scripts/lib/workspace.mjs'
import { readProvenance } from '../../../scripts/lib/install-status.mjs'
export default defineEventHandler(async event => {
  localOnly(event)
  const name = queryValue(getQuery(event).name, 'skill name')
  const skill = (await registry()).skills.find(s => s.name === name)
  if (!skill) throw updatingSkillError(name) ?? createError({ statusCode: 404, statusMessage: 'Skill not found' })
  const text = await skillText(skill)
  const frontmatter = parseSkill(text)?.frontmatter || {}
  let manifest: Record<string, any> = {}
  try { const data = skillFile(WORKSPACE, name, 'skill.yaml'); if (data && data.kind === 'text' && 'content' in data) manifest = parseYaml(data.content) || {} } catch { /* Optional overview metadata stays unavailable for malformed bundles. */ }
  return { ...skill, ...readProvenance(manifest.provenance_meta, WORKSPACE, { includeUpstreamPath: true }), skill_md: text, trigger_name: typeof frontmatter.name === 'string' ? frontmatter.name : skill.name,
    description: typeof frontmatter.description === 'string' ? frontmatter.description : '',
    summary: typeof manifest?.summary === 'string' ? manifest.summary : undefined,
    updated: manifest?.provenance_meta?.updated_at || manifest?.provenance_meta?.ingested_at || skill.updated || skill.added || null,
    updated_by: manifest?.provenance_meta?.updated_by || skill.updated_by || 'unknown (before v0.1)',
    source_url: typeof manifest?.provenance_meta?.origin_url === 'string' ? manifest.provenance_meta.origin_url : undefined,
    scan: await skillScan(skill), ...readOperationState(WORKSPACE) }
})
