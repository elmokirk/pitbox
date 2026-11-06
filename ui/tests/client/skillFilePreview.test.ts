import { describe, expect, it } from 'vitest'
import { localPreviewReason, validImageSrc, type SkillFilePreview } from '../../app/composables/view/useSkillFilePreview'

const image = (patch: Partial<SkillFilePreview> = {}): SkillFilePreview =>
  ({ name: 'a', path: 'a.png', kind: 'image', size: 3, mime: 'image/png', imageBase64: 'AAAA', ...patch })

describe('skill file preview helpers', () => {
  it('skips requests for SKILL.md, blocked and oversized entries', () => {
    expect(localPreviewReason('SKILL.md')).toBe('')
    expect(localPreviewReason('x.sh', { kind: 'blocked' })).toContain('blocked')
    expect(localPreviewReason('x.md', { kind: 'file', size: 256 * 1024 + 1 })).toContain('256 KiB text')
    expect(localPreviewReason('x.png', { kind: 'file', size: 256 * 1024 + 1 })).toBe('')
    expect(localPreviewReason('x.png', { kind: 'file', size: 1024 * 1024 + 1 })).toContain('1 MiB image')
  })
  it('accepts only bounded, well-formed images', () => {
    expect(validImageSrc(image())).toBe('data:image/png;base64,AAAA')
    expect(validImageSrc(image({ mime: 'image/svg+xml' }))).toBe('')
    expect(validImageSrc(image({ imageBase64: 'not base64!' }))).toBe('')
    expect(validImageSrc(image({ size: 1024 * 1024 + 1 }))).toBe('')
  })
})
