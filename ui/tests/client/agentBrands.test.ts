import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { agentBrands, brandFor, brandList, brandIconItems } from '../../app/utils/agentBrands'

const require = createRequire(import.meta.url)
const simpleIcons = require('@iconify-json/simple-icons/icons.json')
const lucideIcons = require('@iconify-json/lucide/icons.json')

describe('agentBrands', () => {
  it('resolves known harness to its simple-icons icon', () => {
    expect(brandFor('claude-code').icon).toBe('i-simple-icons-claude')
    expect(brandFor('codex').icon).toBe('i-simple-icons-openai')
    expect(brandFor('opencode').icon).toBe('i-simple-icons-opencode')
    expect(brandFor('pi').icon).toBe('i-simple-icons-pi')
    expect(brandFor('cursor').label).toBe('Grok Build')
    expect(brandFor('agents').label).toBe('General agents')
    expect(brandFor('codex').iconLabel).toContain('OpenAI parent-brand mark')
  })

  it('returns a generic fallback for unknown ids and never throws', () => {
    const fallback = brandFor('unknown-xyz')
    expect(fallback.monogram).toBe('U')
    expect(fallback.icon).toBe('i-lucide-circle-dot')
    expect(fallback.color).toBe('currentColor')
    expect(fallback.iconLabel).toContain('not an official logo')
    expect(() => brandFor('')).not.toThrow()
    expect(() => brandFor('   ')).not.toThrow()
    for (const id of ['__proto__', 'constructor', 'toString']) {
      expect(brandFor(id).icon).toBe('i-lucide-circle-dot')
    }
  })

  it('resolves the fixed harness id list to distinct icons', () => {
    const ids = ['claude-code', 'codex', 'opencode', 'pi']
    const icons = ids.map(id => brandFor(id).icon)
    expect(new Set(icons).size).toBe(ids.length)
  })

  it('brandList preserves input order', () => {
    const ids = ['pi', 'codex', 'claude-code', 'mystery-tool', 'opencode']
    const list = brandList(ids)
    expect(list.map(brand => brand.label)).toEqual([agentBrands.pi!.label, agentBrands.codex!.label, agentBrands['claude-code']!.label, 'mystery-tool', agentBrands.opencode!.label])
    expect(list.length).toBe(ids.length)
  })

  it('uses available installed icon bodies with theme-inherited color', () => {
    for (const brand of [...Object.values(agentBrands), brandFor('unknown')]) {
      expect(brand.color).toBe('currentColor')
      if (brand.icon.startsWith('i-pitbox-')) {
        expect(readFileSync(new URL(`../../app/assets/icons/${brand.icon.slice(9)}.svg`, import.meta.url), 'utf8')).toContain('fill="currentColor"')
        continue
      }
      const prefix = brand.icon.startsWith('i-simple-icons-') ? 'i-simple-icons-' : 'i-lucide-'
      const collection = prefix === 'i-simple-icons-' ? simpleIcons : lucideIcons
      expect(collection.icons[brand.icon.slice(prefix.length)]?.body).toContain('currentColor')
    }
    expect(brandFor('hermes').icon).toBe('i-pitbox-hermes-agent')
    expect(brandFor('cursor')).toMatchObject({ label: 'Grok Build', icon: 'i-simple-icons-cursor' })
    expect(brandFor('agents').icon).toBe('i-lucide-bot')
  })

  it('builds selector items from the central brands and wires the Connect trigger', () => {
    const ids = ['codex', 'opencode', 'claude-code']
    expect(brandIconItems(ids)).toEqual(ids.map(value => ({ value, label: brandFor(value).label, icon: brandFor(value).icon })))
    expect(brandIconItems(['__proto__'])[0]?.icon).toBe('i-lucide-circle-dot')
    const dialog = readFileSync(new URL('../../app/components/agents/AgentConnectDialog.vue', import.meta.url), 'utf8')
    expect(dialog).toContain("brandIconItems<AgentClient>(['codex', 'opencode', 'claude-code'])")
    expect(dialog).toContain('<AgentTargetSelect v-model="client" :items="clients"')
  })
})
