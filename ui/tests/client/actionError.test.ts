import { describe, expect, it } from 'vitest'
import { unlistedReceiptErrors } from '../../shared/actionError'
import { actionError } from '../../app/composables/useActionPlan'

describe('reviewable action failures', () => {
  it('shows the structured CLI rejection rather than a generic transport message', () => {
    expect(actionError({ message: '422 rejected', data: { statusCode: 422, data: { errors: [{ message: 'Target shares a directory with another tool; review global deactivation.' }] } } })).toContain('shares a directory')
  })
  it('invalidates stale confirmation even when status is nested in the HTTP error body', () => {
    expect(actionError({ data: { statusCode: 409, data: { errors: [{ message: 'stale' }] } } })).toContain('request a new preview')
  })
  it('includes the repair hint and code for a CLI action rejection', () => {
    const errors = [{ code: 'legacy-layout', message: 'Legacy workspace layout found.', hint: 'Run pitbox validate after moving Skills.' }]
    expect(actionError({ statusCode: 422, data: { errors } })).toBe('Legacy workspace layout found. Run pitbox validate after moving Skills. (legacy-layout)')
  })
  it('formats a duplicate upload with the filename, recovery and stable code', () => {
    const data = { code: 'duplicate-upload', source: 'example.zip', message: 'example.zip is already uploaded.', hint: 'Open Uploaded files to review it, or rename your upload.' }
    expect(actionError({ data: { statusCode: 409, data } })).toBe('example.zip is already uploaded. Open Uploaded files to review it, or rename your upload. (duplicate-upload)')
  })
  it('keeps other conflicts on the fresh-preview recovery path', () => {
    expect(actionError({ statusCode: 409, statusMessage: 'Plan changed' })).toContain('request a new preview')
    expect(actionError({ statusCode: 422, statusMessage: 'Upload unavailable' })).toBe('Upload unavailable')
  })
})

it('retains independent errors and avoids repeating an item diagnostic', () => {
  const installation = { code: 'sync-batch-failed', source: 'pi', message: 'The installer did not complete.' }
  const unrelated = { ...installation, source: 'cursor' }
  const items = [{ target: 'pi', error: { code: installation.code, message: 'The copy could not be verified.' } }]
  expect(unlistedReceiptErrors({ actions: [], warnings: [], errors: [installation, unrelated], data: { items } })).toEqual([unrelated])
})

it('retains the Skill and code in a stale HTTP action response', () => {
  const data = {
    code: 'request-failed', message: 'CLI rejected the operation; refresh and preview again',
    hint: 'Retry the request. If it still fails, run pitbox doctor.',
    errors: [{ skill: 'demo-skill', code: 'plan-stale', message: 'The reviewed Skill changed before the action.', hint: 'Request a fresh preview.' }]
  }
  const response = { error: true, statusCode: 409, statusMessage: data.message, message: data.message, data }
  expect(actionError({ statusCode: 409, data: response })).toBe('demo-skill: This Skill changed after you reviewed it. Review it again. (plan-stale)')
})

it('retains an affected item from a validated stale batch refusal', () => {
  const diagnostic = { code: 'plan-stale', message: 'The reviewed Skill changed.', hint: 'Review it again.' }
  const data = { errors: [diagnostic], items: [{ skill: 'demo-skill', status: 'failed', error: diagnostic }] }
  expect(actionError({ statusCode: 409, data: { statusCode: 409, data } })).toContain('demo-skill')
})
