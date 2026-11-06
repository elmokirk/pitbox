import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import InstallStateLabel from '../../app/components/brand/InstallStateLabel.vue'
import { INSTALLATION_STATES } from '../../app/utils/installationHealth'

it('renders each shared state with an accessible name and distinct group shape', async () => {
  for (const state of Object.values(INSTALLATION_STATES)) {
    expect(state.label).toBeTruthy(); expect(state.icon).toMatch(/^i-lucide-/); expect(state.aria).toBeTruthy()
    const app = createSSRApp(InstallStateLabel, { chip: { harness: 'pi', state: state.key, text: `Pi: ${state.label}` } })
    app.component('UTooltip', { setup: (_, { slots }) => () => slots.default?.() })
    app.component('UIcon', { setup: () => () => h('i') })
    const html = await renderToString(app)
    expect(html).toContain(`aria-label="Pi: ${state.label}"`)
    expect(html).toContain(`data-shape="${state.shape}"`)
    if (state.color === 'error') expect(html).toContain('×')
    if (['older_copy', 'differs', 'changed'].includes(state.key)) expect(state).toMatchObject({ color: 'warning', shape: 'ring' })
  }
})

it('keeps warning text above AA contrast on the dark surface and subtle wash', () => {
  const css = readFileSync(new URL('../../app/assets/css/theme.css', import.meta.url), 'utf8')
  expect(css).toContain('--ui-warning: var(--sb-warning)')
  const dark = css.slice(css.indexOf('.dark {'))
  const rgb = (name: string) => dark.match(new RegExp(`${name}: #([a-f0-9]{6})`))![1]!.match(/../g)!.map(hex => parseInt(hex, 16))
  const luminance = (rgb: number[]) => rgb.map(channel => channel / 255).map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4).reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i]!, 0)
  const warning = rgb('--sb-warning'), surface = rgb('--sb-surface')
  for (const alpha of [0, .1]) {
    const background = surface.map((channel, i) => channel * (1 - alpha) + warning[i]! * alpha)
    expect((luminance(warning) + .05) / (luminance(background) + .05)).toBeGreaterThanOrEqual(4.5)
  }
})

it('shows aliases neutrally and prevents counting or changing them as installations', async () => {
  const { matrixCell, manageChanges } = await import('../../app/utils/manageAgents')
  const { installationDescription } = await import('../../app/utils/installationHealth')
  const skill = { name: 'demo', status: 'consistent', kind: {}, registry: { lifecycle: 'active', targets: ['pi'] }, targets: { pi: { kind: 'linked', state: 'linked' as const, linked_to: 'claude-code' } } }
  expect(installationDescription(skill, 'pi')).toBe('Same folder as Claude Code')
  const cell = matrixCell(skill, { id: 'pi', label: 'Pi', destination: '/fixture/pi', available: true, visible_to: ['pi'], linked_to: 'claude-code' })
  expect(cell).toMatchObject({ initial: false, checked: false, reason: 'Same folder as Claude Code; manage it there' })
  expect(manageChanges([{ ...cell, checked: true }])).toEqual([])
})
