import { expect, it } from 'vitest'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { readFileSync } from 'node:fs'
import SkillLoadFailures from '../../app/components/skills/SkillLoadFailures.vue'

async function render(total: number, truncated = false) {
  const app = createSSRApp(SkillLoadFailures, { failures: { total, truncated, items: total ? [{ name: 'broken-skill', path: 'skills/active/meta/broken-skill', code: 'invalid-manifest', message: 'Invalid YAML in skill.yaml.' }] : [] } })
  app.component('UBadge', defineComponent({ setup: (_, { slots, attrs }) => () => h('span', attrs, slots.default?.()) }))
  app.component('UTooltip', defineComponent({ props: { text: String }, setup: (props, { slots }) => () => h('span', { title: props.text }, slots.default?.()) }))
  app.component('UButton', defineComponent({ setup: (_, { attrs }) => () => h('button', attrs) }))
  return renderToString(app)
}
it('names failures, recovery and CLI validation in an amber warning without visible folder paths', async () => {
  const html = await render(1)
  expect(html).toContain('1 Skill could not be loaded')
  expect(html).toContain('broken-skill')
  expect(html).toContain('Invalid YAML in skill.yaml.')
  expect(html).toContain('Fix the file, then run Refresh')
  expect(html).toContain('pitbox validate')
  expect(html).toContain('color="warning"')
  expect(html).toContain('Folder for broken-skill')
  expect(html).toContain('i-lucide-info')
  expect(html.replace(/title="[^"]*"/g, '')).not.toContain('skills/active/meta')
  expect(await render(0)).not.toContain('could not be loaded')
  expect(await render(51, true)).toContain('Showing the first 50')
})
it('shows the warning in both the Skills page and Inbox', () => {
  for (const page of ['index', 'ingest']) {
    expect(readFileSync(new URL(`../../app/pages/${page}.vue`, import.meta.url), 'utf8')).toContain('<SkillLoadFailures')
  }
})
