import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from '@vue/compiler-sfc'
import type { ElementNode, RootNode } from '@vue/compiler-dom'
import { expect, it } from 'vitest'

const app = new URL('../../app/', import.meta.url)
const writeLabel = /^(Add .+ to Inbox|Apply these files|Activate |Bring (?:installed Skills|this copy)|Check (?:again|for updates|sources)|Confirm|Create pack|Edit (?:file|tags|Description)|Install (?:this Pack|workspace version)|Keep this installed version|Manage in agents|Reject request|Remove through Manage in agents|Restore previous agents|Review (?:activation|all |approval|changes|denial|import|installation|new pack|save|selected Skills)|Turn (?:on|off)|Update & sync Active|Upload and review|Yes, review agent updates)/
const writeHandler = /\b(?:action\.(?:execute|preview)|activateCleanInbox|activateLibrary|activateSelected|reviewDeletion|openImport|rolloutEdit|restoreAgents)\b/

it('guards the inventory of workspace write buttons with the shared busy tooltip', () => {
  const controls: string[] = []
  const unguarded: string[] = []
  const controlsAvailableWhileBusy: Record<string, string[]> = {}
  const files = readdirSync(fileURLToPath(app), { recursive: true })
    .filter(file => file.endsWith('.vue')).map(file => file.replaceAll('\\', '/')).sort()
  for (const name of files) {
    const { descriptor } = parse(readFileSync(new URL(name, app), 'utf8'))
    function visit(node: RootNode | ElementNode, guard?: string) {
      if (node.type === 1) {
        const attrs = node.props.filter(prop => prop.type === 6)
        const directives = node.props.filter(prop => prop.type === 7)
        if (node.tag === 'WorkspaceActionTooltip' && attrs.some(attr => attr.name === 'write')) {
          const slot = directives.find(prop => prop.name === 'slot')?.exp
          guard = slot?.type === 4 ? /busy\s*:\s*(\w+)/.exec(slot.content)?.[1] || 'busy' : undefined
        }
        if (['UButton', 'button'].includes(node.tag)) {
          const bound = (key: string) => directives.find(prop => prop.arg?.type === 4 && prop.arg.content === key)?.exp
          const expression = (key: string) => {
            const value = bound(key)
            return value?.type === 4 ? value.content : ''
          }
          const label = attrs.find(attr => attr.name === 'label' || attr.name === 'aria-label')?.value?.content || expression('label')
          const click = expression('click')
          const destination = expression('to') || attrs.find(attr => attr.name === 'to')?.value?.content
          const guarded = guard && new RegExp(`\\b${guard}\\b`).test(expression('disabled'))
          const write = writeLabel.test(label) || /['`](?:Review (?!findings\b|\$\{importedCount\} new)|Check sources|Reject request|Apply these files)/.test(label) ||
            writeHandler.test(click) || attrs.some(attr => attr.name === 'type' && attr.value?.content === 'submit')
          if (write) {
            const control = `${name} · ${label || click}`
            controls.push(control)
            if (!guarded) unguarded.push(control)
          }
          // Review additions even when a new label or handler does not match the write patterns.
          if (!guarded && (click || destination)) {
            (controlsAvailableWhileBusy[name] ||= []).push([label, click || destination].filter(Boolean).join(' → '))
          }
        }
      }
      for (const child of node.children) if (child.type === 1) visit(child, guard)
    }
    if (descriptor.template) visit(descriptor.template.ast)
  }
  expect(controls.length).toBeGreaterThan(30)
  expect(unguarded).toEqual([])
  expect(Object.entries(controlsAvailableWhileBusy).map(([name, controls]) => `${name}: ${controls.join(' | ')}`).join('\n')).toMatchSnapshot()
})
