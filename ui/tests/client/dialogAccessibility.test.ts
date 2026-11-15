import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { baseParse, NodeTypes, type ElementNode, type RootNode, type TemplateChildNode } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import { expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../app/components/', import.meta.url))
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(dir, entry.name)) : entry.name.endsWith('.vue') ? [join(dir, entry.name)] : [])
}
function elements(node: RootNode | TemplateChildNode): ElementNode[] {
  return node.type === NodeTypes.ROOT || node.type === NodeTypes.ELEMENT ? [...(node.type === NodeTypes.ELEMENT ? [node] : []), ...node.children.flatMap(elements)] : []
}
function has(node: ElementNode, name: string) {
  return node.props.some(prop => prop.type === NodeTypes.ATTRIBUTE ? prop.name === name && !!prop.value?.content : prop.arg?.type === NodeTypes.SIMPLE_EXPRESSION && prop.arg.content === name && !!prop.exp)
}

it('gives every dialog an accessible title and every icon-only button a label', () => {
  const reviewed: string[] = []
  for (const file of files(root)) {
    const source = readFileSync(file, 'utf8')
    if (!file.endsWith('Dialog.vue') && !source.includes('<UModal')) continue
    reviewed.push(file.slice(root.length).replaceAll('\\', '/'))
    const nodes = elements(baseParse(parse(source).descriptor.template!.content))
    const modals = nodes.filter(node => node.tag === 'UModal' || node.tag === 'component' && has(node, 'is'))
    expect(modals.length, file).toBeGreaterThan(0)
    for (const node of modals) expect(has(node, 'title') || has(node, 'aria-labelledby'), file).toBe(true)
    for (const node of nodes.filter(node => node.tag === 'UButton' && has(node, 'icon') && !has(node, 'label') && !node.children.length)) expect(has(node, 'aria-label'), file).toBe(true)
  }
  expect(reviewed.sort()).toEqual([
    'HelpCenterDialog.vue', 'actions/ActionPlanDialog.vue', 'agents/AgentConnectDialog.vue', 'inbox/RequestQueue.vue', 'packs/PacksWorkspace.vue',
    'skills/AdoptionSelectionDialog.vue', 'skills/InstallTargetsDialog.vue', 'skills/ManageAgentsDialog.vue', 'skills/SkillReaderDialog.vue', 'skills/TagEditorDialog.vue', 'skills/UpdateCheckDialog.vue'
  ])
})

it('retains library Escape, initial focus, return focus and labelled close-button defaults', () => {
  const source = (path: string) => readFileSync(fileURLToPath(new URL(`../../node_modules/${path}`, import.meta.url)), 'utf8')
  const modal = source('@nuxt/ui/dist/runtime/components/Modal.vue')
  expect(modal).toContain('escapeKeyDown')
  expect(modal).toContain('if (!props.dismissible)')
  expect(modal).toContain(":aria-label=\"t('modal.close')\"")
  const focus = source('reka-ui/src/FocusScope/FocusScope.vue')
  expect(focus).toContain('focusFirst')
  expect(source('reka-ui/src/Dialog/DialogContentImpl.vue')).toContain('rootContext.triggerElement.value = getActiveElement()')
  expect(source('reka-ui/src/Dialog/DialogContentModal.vue')).toContain('rootContext.triggerElement.value?.focus()')
  for (const file of ['actions/ActionPlanDialog.vue', 'skills/ManageAgentsDialog.vue', 'skills/SkillReaderDialog.vue', 'packs/PacksWorkspace.vue']) {
    const text = readFileSync(join(root, file), 'utf8')
    expect(text, file).toContain(':dismissible=')
    expect(text, file).toMatch(/:close="[^\n]+disabled: true/)
  }
})
