import { describe, expect, it } from 'vitest'
import { bundleName } from '../../app/utils/sourceKey'
import { skillColumnValues } from '../../app/utils/skillColumnMenu'

// The Bundle column names the root folder of a nested Skill when no Library is recorded.
describe('Bundle column', () => {
  it('derives the Bundle of a nested Skill from its folder', () => {
    const nested = { name: 'logo-usage', path: 'skills/inbox/creative/brand-kit/skills/logo-usage', library: null }
    expect(bundleName(nested)).toBe('brand-kit')
    expect(skillColumnValues(nested, 'library')).toEqual(['brand-kit'])
    expect(bundleName({ name: 'brand-kit', path: 'skills/inbox/creative/brand-kit', library: null })).toBeUndefined()
    expect(skillColumnValues({ name: 'solo', path: 'skills/active/knowledge/solo' }, 'library')).toEqual(['No Bundle'])
    expect(bundleName({ name: 'member', path: 'skills/active/x/root/skills/member', library: 'recorded' })).toBe('recorded')
  })
})
