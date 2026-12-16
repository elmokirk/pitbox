import { describe, expect, it } from 'vitest'
import { bundleName } from '../../app/utils/sourceKey'
import { skillColumnValues } from '../../app/utils/skillColumnMenu'

// The Bundle column names the root folder of a nested Skill when no Bundle is recorded.
describe('Bundle column', () => {
  it('derives the Bundle of a nested Skill from its folder', () => {
    const nested = { name: 'logo-usage', path: 'skills/inbox/creative/brand-kit/skills/logo-usage', bundle: null }
    expect(bundleName(nested)).toBe('brand-kit')
    expect(skillColumnValues(nested, 'bundle')).toEqual(['brand-kit'])
    expect(bundleName({ name: 'brand-kit', path: 'skills/inbox/creative/brand-kit', bundle: null })).toBeUndefined()
    expect(skillColumnValues({ name: 'solo', path: 'skills/active/knowledge/solo' }, 'bundle')).toEqual(['No Bundle'])
    expect(bundleName({ name: 'member', path: 'skills/active/x/root/skills/member', bundle: 'recorded' })).toBe('recorded')
  })
})
