import { localOnly, runSkillctl } from '../utils/pitbox'
import type { DoctorResponse } from '#shared/types/pitbox'

const hintCommands = ['pitbox validate', 'pitbox registry build --yes', 'npm run build', 'pitbox ops clear --yes', 'git add -f registry/packs.yaml']

export default defineEventHandler(async event => {
  localOnly(event)
  const result = await runSkillctl(['doctor', '--verbose', '--json'], 30000)
  const checks: DoctorResponse['checks'] = result.data!.checks.map(({ id, status, message, hint }: DoctorResponse['checks'][number]) => {
    const command = hintCommands.find(command => hint.includes(command))
    return { id, status, message, hint, ...(command ? { command } : {}) }
  })
  const counts: DoctorResponse['counts'] = { pass: 0, info: 0, warn: 0, fail: 0 }
  for (const check of checks) counts[check.status]++
  return { checks, counts, generated: new Date().toISOString() } satisfies DoctorResponse
})
