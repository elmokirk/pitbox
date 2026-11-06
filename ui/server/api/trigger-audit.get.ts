import { SKILL_NAME_RE } from '#shared/constants'
import { localOnly, runSkillctl } from '../utils/pitbox'

export default defineEventHandler(async event => {
  localOnly(event)
  const { data } = await runSkillctl(['trigger-audit', 'all', '--top', '50', '--json'])
  if (!data || !Number.isSafeInteger(data.summary?.scanned) || data.summary.scanned < 0 || !Array.isArray(data.conflicts) || data.conflicts.some((pair: Record<string, unknown> | null) =>
    !pair || typeof pair.a !== 'string' || !SKILL_NAME_RE.test(pair.a) || typeof pair.b !== 'string' || !SKILL_NAME_RE.test(pair.b)
    || typeof pair.score !== 'number' || !Number.isFinite(pair.score) || !Array.isArray(pair.sharedTokens)
    || pair.sharedTokens.length > 5 || !pair.sharedTokens.every((token: unknown) => typeof token === 'string' && token.length <= 100)
  )) throw createError({ statusCode: 502, statusMessage: 'Invalid trigger audit response' })

  return {
    scope: { lifecycle: 'all', scanned: data.summary.scanned, top: 50 },
    conflicts: data.conflicts.slice(0, 50).map((pair: { a: string; b: string; score: number; sharedTokens: string[] }) => ({
      a: pair.a, b: pair.b, score: pair.score, sharedTokens: pair.sharedTokens
    }))
  }
})
