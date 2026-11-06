import { describe, expect, it } from 'vitest'
import { actionError } from '../../app/composables/useActionPlan'

describe('reviewable action failures', () => {
  it('shows the structured CLI rejection rather than a generic transport message', () => {
    expect(actionError({ message: '422 rejected', data: { statusCode: 422, data: { errors: [{ message: 'Target shares a directory with another tool; review global deactivation.' }] } } })).toContain('shares a directory')
  })
  it('invalidates stale confirmation even when status is nested in the HTTP error body', () => {
    expect(actionError({ data: { statusCode: 409, data: { errors: [{ message: 'stale' }] } } })).toContain('request a new preview')
  })
  it.each([
    { statusCode: 409, statusMessage: 'Staged file already exists' },
    { status: 409, data: { statusMessage: 'Staged file already exists' } },
    { data: { statusCode: 409, statusMessage: 'Staged file already exists' } }
  ])('explains a duplicate upload without claiming that the revision changed: %j', failure => {
    expect(actionError(failure)).toBe('Staged file already exists. Open Staged files to review it, or rename your upload.')
  })
  it('keeps other conflicts on the fresh-preview recovery path', () => {
    expect(actionError({ statusCode: 409, statusMessage: 'Plan changed' })).toContain('request a new preview')
    expect(actionError({ statusCode: 422, statusMessage: 'Staged file already exists' })).toBe('Staged file already exists')
  })
})
