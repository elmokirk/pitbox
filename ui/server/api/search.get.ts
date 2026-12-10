import { rankBM25 } from '../../../scripts/lib/bm25.mjs'
import { localOnly, registry } from '../utils/pitbox'
export default defineEventHandler(async event => {
  localOnly(event)
  const q = getQuery(event).q
  if (typeof q !== 'string' || !q.trim() || q.trim().startsWith('--') || q.length > 256 || /[\x00-\x1f]/.test(q)) throw createError({ statusCode: 400, statusMessage: 'Invalid search query' })
  const { skills, operation_running, current_operation } = await registry()
  const docs = skills.filter(skill => ['active', 'inbox', 'deprecated'].includes(skill.lifecycle ?? '')).map(skill => ({ name: skill.name, desc: skill.description, library: skill.library, labels: skill.labels }))
  const results = rankBM25(docs, q, docs.length).map((row: { name: string; desc: string; score: number }) => ({
    name: row.name, description: row.desc, score: Number(row.score.toFixed(4))
  }))
  return { query: q, ...(operation_running ? { operation_running, current_operation } : {}), results }
})
