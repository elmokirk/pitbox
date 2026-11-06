import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
vi.mock('../../app/components/skills/SkillReaderContent.vue', () => ({
  default: { props: ['name', 'manage'], setup: (props: { name: string; manage: boolean }) => () => h('div', { 'data-manage': String(props.manage) }, props.name) }
}))
import SkillPage from '../../app/pages/skills/[name].vue'

afterEach(() => vi.unstubAllGlobals())
it('opens Manage in agents from the Installations link query only', async () => {
  vi.stubGlobal('computed', computed)
  for (const [query, expected] of [[{ manage: '1' }, 'true'], [{}, 'false'], [{ manage: '0' }, 'false']] as const) {
    vi.stubGlobal('useRoute', () => ({ params: { name: 'demo' }, query }))
    const html = await renderToString(createSSRApp(SkillPage))
    expect(html).toContain(`data-manage="${expected}"`)
    expect(html).toContain('demo')
  }
})
