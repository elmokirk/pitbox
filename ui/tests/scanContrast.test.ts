import { expect, it } from 'vitest'
import fs from 'node:fs'
const read = (file: string) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
it('keeps small scan warning text at 4.5:1 or higher in both themes and at least 13px', () => {
  const theme = read('../app/assets/css/theme.css')
  const block = read('../app/components/skills/SkillScanBlock.vue')
  expect(block).toContain('color: var(--sb-danger)')
  expect(block).toContain('var(--sb-danger) 6%, var(--sb-surface)')
  const luminance = (rgb: number[]) => rgb.map(v => { const c=v/255; return c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4 }).reduce((sum,v,i) => sum+v*[.2126,.7152,.0722][i]!,0)
  for (const part of [theme.split('.dark')[0]!, theme.split('.dark')[1]!]) {
    const color = (key: string) => part.match(new RegExp('--sb-'+key+': #([a-f0-9]{6})'))![1]!.match(/../g)!.map(hex => parseInt(hex,16))
    const fg=color('danger'), surface=color('surface'), bg=fg.map((v,i) => .06*v+.94*surface[i]!)
    const a=luminance(fg),b=luminance(bg)
    expect((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toBeGreaterThanOrEqual(4.5)
  }
  const rule = block.match(/\.finding-location, \.finding-message \{([^}]+)/)![1]!
  expect(Number(rule.match(/font-size: (\d+)px/)![1])).toBeGreaterThanOrEqual(13)
})
