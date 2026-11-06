import { describe, expect, it } from 'vitest'
import { PLAN_REF_RE, STAGED_NAME_RE } from '../shared/constants'

describe('shared constants', () => {
  it('accepts plain staged archive names only', () => {
    for (const ok of ['demo.zip', 'My-Skill_1.skill', 'a.b.zip']) expect(STAGED_NAME_RE.test(ok)).toBe(true)
    for (const bad of ['..zip', 'a..b.zip', '.hidden.zip', 'demo.txt', 'dir/demo.zip', `${'a'.repeat(129)}.zip`]) expect(STAGED_NAME_RE.test(bad)).toBe(false)
  })
  it('accepts lowercase 64-char hex plan refs only', () => {
    expect(PLAN_REF_RE.test('a'.repeat(64))).toBe(true)
    expect(PLAN_REF_RE.test('A'.repeat(64))).toBe(false)
    expect(PLAN_REF_RE.test('a'.repeat(63))).toBe(false)
  })
})
