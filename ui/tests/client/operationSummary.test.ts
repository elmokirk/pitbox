import { describe, expect, it } from 'vitest'
import { actionSummary } from '../../app/utils/view/actionSummary'

describe('batch cancellation summaries', () => {
  it('keeps the first item failure visible when cancellation stops the next item', () => {
    const error = { code: 'update-failed', message: 'The first Skill could not be updated.' }
    const receipt = { actions: [], warnings: [], errors: [error], data: {
      cancelled: true, items: [{ status: 'failed', error }, { status: 'not-run' }]
    } }
    expect(actionSummary([receipt], 'updateAll')).toEqual({ text: 'Stopped with errors', color: 'error' })
  })
})
