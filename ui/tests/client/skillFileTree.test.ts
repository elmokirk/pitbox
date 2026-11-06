import { describe, expect, it } from 'vitest'
import { buildSkillFileTree, resolveSkillMarkdownLink } from '../../app/utils/skillFileTree'

describe('bundle file tree', () => {
  it('groups actual nested folders before files and reports depth and ancestry', () => {
    const rows = buildSkillFileTree([
      { path: 'SKILL.md', kind: 'file', size: 10 },
      { path: 'references/deep/guide.md', kind: 'file', size: 20 },
      { path: 'assets/logo.png', kind: 'file', size: 30 },
      { path: 'references/intro.md', kind: 'file', size: 40 },
      { path: 'scripts/check.ts', kind: 'file', size: 50 }
    ])
    expect(rows.map(row => [row.path, row.kind, row.depth])).toEqual([
      ['assets', 'folder', 0], ['assets/logo.png', 'file', 1],
      ['references', 'folder', 0], ['references/deep', 'folder', 1],
      ['references/deep/guide.md', 'file', 2], ['references/intro.md', 'file', 1],
      ['scripts', 'folder', 0], ['scripts/check.ts', 'file', 1], ['SKILL.md', 'file', 0]
    ])
    expect(rows.find(row => row.path === 'references/deep/guide.md')?.ancestors).toEqual(['references', 'references/deep'])
    expect(rows.filter(row => row.kind === 'folder')).toHaveLength(4)
  })

  it('retains blocked entries and reasons instead of treating them as folders', () => {
    const rows = buildSkillFileTree([
      { path: 'assets/linked', kind: 'blocked', size: 0, reason: 'Links are blocked' },
      { path: '../escape', kind: 'blocked', size: 0, reason: 'Unsafe path' }
    ])
    expect(rows[1]).toMatchObject({ path: 'assets/linked', kind: 'blocked', depth: 1, reason: 'Links are blocked' })
    expect(rows[2]).toMatchObject({ path: '../escape', kind: 'blocked', depth: 0, ancestors: [], reason: 'Unsafe path' })
  })

  it('keeps blocked directory names and unsafe paths as non-expandable entries', () => {
    const rows = buildSkillFileTree([{ path: 'linked-directory', kind: 'blocked', size: 0 }, { path: 'https://host/file', kind: 'file', size: 1 }])
    expect(rows.map(row => row.kind)).toEqual(['blocked', 'blocked'])
    expect(rows[1]?.reason).toBe('Unsafe bundle-relative path')
    expect(buildSkillFileTree([])).toEqual([])
  })

  it('uses every real nesting level rather than grouping by just the first folder', () => {
    const path = 'a/b/c/d/e/f/g/h/file.md'
    const rows = buildSkillFileTree([{ path, kind: 'file', size: 1 }])
    expect(rows).toHaveLength(9)
    expect(rows.at(-1)).toMatchObject({ path, depth: 8, label: 'file.md' })
    expect(rows.at(-1)?.ancestors).toHaveLength(8)
  })
})

describe('bundle-relative Markdown links', () => {
  it('resolves nested, sibling, root and encoded filenames inside the bundle', () => {
    expect(resolveSkillMarkdownLink('SKILL.md', './references/intro.md#usage')).toBe('references/intro.md')
    expect(resolveSkillMarkdownLink('references/deep/guide.md', '../intro.md')).toBe('references/intro.md')
    expect(resolveSkillMarkdownLink('references/intro.md', '../SKILL.md')).toBe('SKILL.md')
    expect(resolveSkillMarkdownLink('SKILL.md', 'references/%67uide.md')).toBe('references/guide.md')
    expect(resolveSkillMarkdownLink('SKILL.md', 'references/my%20guide.md')).toBe('references/my guide.md')
  })

  it.each([
    '../outside.md', 'references/../../outside.md', '%2e%2e/outside.md', '/etc/passwd', '//host/file',
    'https://host/file', 'mailto:a@b.test', 'javascript:alert(1)', 'data:text/html,hello',
    'file:///C:/file', 'C:/file', 'a\\b', '%5c%5chost/file', '%252e%252e/outside',
    'guide.md?file=other', 'bad%xx.md', 'guide%00.md', '%20javascript:alert(1)', '#section', ''
  ])('rejects traversal, URI or invalid destination %s', href => {
    expect(resolveSkillMarkdownLink('SKILL.md', href)).toBeNull()
  })

  it('rejects an unsafe current file as well as an unsafe link', () => {
    expect(resolveSkillMarkdownLink('../SKILL.md', 'guide.md')).toBeNull()
    expect(resolveSkillMarkdownLink('https://host/SKILL.md', 'guide.md')).toBeNull()
  })
})
