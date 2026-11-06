import { describe, expect, it } from 'vitest'
import { PACK_NAME_PATTERN, composePackDescription, initialWizardMembers, isValidPackName } from '../../app/utils/packWizard'

describe('PackWizard pure logic', () => {
  it('validates kebab-case pack names', () => {
    expect(isValidPackName('my-pack')).toBe(true)
    expect(isValidPackName('pack-2-go')).toBe(true)
    expect(isValidPackName('a')).toBe(true)
    expect(isValidPackName('My-Pack')).toBe(false)
    expect(isValidPackName('-leading')).toBe(false)
    expect(isValidPackName('trailing-')).toBe(false)
    expect(isValidPackName('double--dash')).toBe(false)
    expect(isValidPackName('')).toBe(false)
    expect(isValidPackName('   ')).toBe(false)
    expect(isValidPackName(' team-review ')).toBe(false)
    expect(isValidPackName('a'.repeat(129))).toBe(false)
    expect(PACK_NAME_PATTERN).toBe('[a-z0-9]+(-[a-z0-9]+)*')
  })

  it('description is optional and notes are only stored when typed', () => {
    expect(composePackDescription('', '')).toBeUndefined()
    expect(composePackDescription('  ', '   ')).toBeUndefined()
    expect(composePackDescription('Team essentials', '')).toBe('Team essentials')
    expect(composePackDescription('', 'intended repo: x')).toBe('intended repo: x')
    expect(composePackDescription('Team essentials', 'intended repo: x')).toBe('Team essentials (intended repo: x)')
  })

  it('members preselect copies the selection without sharing identity', () => {
    const selected = ['alpha-skill', 'beta-skill']
    const members = initialWizardMembers(selected)
    expect(members).toEqual(['alpha-skill', 'beta-skill'])
    members.push('gamma-skill')
    expect(selected).toEqual(['alpha-skill', 'beta-skill'])
  })

  it('preselect never throws on an empty selection', () => {
    expect(initialWizardMembers([])).toEqual([])
  })
})