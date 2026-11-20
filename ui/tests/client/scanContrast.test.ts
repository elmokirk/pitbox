import { expect, it } from 'vitest'
import fs from 'node:fs'
const theme = fs.readFileSync(new URL('../../app/assets/css/theme.css', import.meta.url), 'utf8')
const luminance = (rgb: number[]) => rgb.map(v => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4 }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i]!, 0)
it('all semantic badge text and surface pairs meet AA in both themes', () => {
  for (const part of [theme.split('.dark')[0]!, theme.split('.dark')[1]!]) {
    const color = (key: string) => part.match(new RegExp('--sb-' + key + ': #([a-f0-9]{6})'))![1]!.match(/../g)!.map(hex => parseInt(hex, 16))
    for (const role of ['success', 'warning', 'danger', 'ink']) {
      const a = luminance(color(role)), b = luminance(color('surface'))
      expect((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toBeGreaterThanOrEqual(4.5)
    }
  }
})
