import { describe, expect, it } from 'vitest'
import { toggleItem } from '../../app/utils/view/toggleItem'

describe('toggleItem', () => {
  it('adds a missing item and removes a present one without mutating', () => {
    const list = ['a']
    expect(toggleItem(list, 'b')).toEqual(['a', 'b'])
    expect(toggleItem(list, 'a')).toEqual([])
    expect(list).toEqual(['a'])
  })
})
