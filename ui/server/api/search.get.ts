import { localOnly, orderedWorkspaceOperation, registry, runSkillctl } from '../utils/pitbox'
export default defineEventHandler(async event => {
  localOnly(event)
  const q = getQuery(event).q
  if (typeof q !== 'string' || !q.trim() || q.trim().startsWith('--') || q.length > 256 || /[\x00-\x1f]/.test(q)) throw createError({ statusCode: 400, statusMessage: 'Invalid search query' })
  const count = (await registry()).skills.length
  if (!count) return { query: q, results: [] }
  const { data } = await orderedWorkspaceOperation(() => runSkillctl(['search', q, '--all', '--k', String(count), '--json']))
  if (!data || !Array.isArray(data.results)) throw createError({ statusCode: 502, statusMessage: 'Invalid search result' })
  return { query: q, results: data.results.map((r: { name: string; description: string; score: number }) => ({ name: r.name, description: r.description, score: r.score })) }
})
