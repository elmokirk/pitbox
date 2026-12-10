import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from '@vue/compiler-sfc'
import type { ElementNode, RootNode, TemplateChildNode } from '@vue/compiler-dom'
import { expect, it } from 'vitest'

// AC8 (ADR-004 rule 5): retired product words never reach visible UI text.
const retired = /\b(review candidates|candidates?|standalone|origins?)\b/i
const roots = ['../../app/', '../../shared/'].map(path => new URL(path, import.meta.url))
const literal = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g
const prose = (text: string) => /\s/.test(text.trim()) || /^[A-Z]/.test(text.trim())
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
const literals = (source: string) => [...code(source).matchAll(literal)].map(match => match[1] ?? match[2] ?? match[3] ?? '').filter(prose)
const technical = new Set(['class', 'id', 'to', 'href', 'name', 'key', 'icon', 'type', 'ref', 'for', 'accept', 'role', 'layout', 'position', 'variant', 'color', 'size'])

function visibleTexts(file: string, source: string) {
  if (!file.endsWith('.vue')) return literals(source)
  const { descriptor } = parse(source)
  const texts = [descriptor.script?.content, descriptor.scriptSetup?.content].flatMap(script => script ? literals(script) : [])
  const visit = (node: RootNode | TemplateChildNode) => {
    if (node.type === 2) texts.push(node.content)
    if (node.type === 5 && node.content.type === 4) texts.push(...literals(node.content.content))
    if (node.type === 1) for (const prop of (node as ElementNode).props) {
      if (prop.type === 6 && prop.value && !technical.has(prop.name) && !prop.name.startsWith('data-')) texts.push(prop.value.content)
      if (prop.type === 7 && prop.exp?.type === 4 && !['for', 'slot', 'model'].includes(prop.name)) texts.push(...literals(prop.exp.content))
    }
    if ('children' in node && Array.isArray(node.children)) for (const child of node.children) if (typeof child === 'object') visit(child as TemplateChildNode)
  }
  if (descriptor.template) visit(descriptor.template.ast as RootNode)
  return texts
}

it('keeps "Review candidates", "candidate", "Standalone" and "Origin" out of visible UI text', () => {
  const found: string[] = []
  for (const root of roots) {
    for (const name of readdirSync(fileURLToPath(root), { recursive: true }).map(String).filter(file => /\.(vue|ts)$/.test(file))) {
      for (const text of visibleTexts(name, readFileSync(new URL(name.replaceAll('\\', '/'), root), 'utf8'))) {
        if (retired.test(text)) found.push(`${name.replaceAll('\\', '/')}: ${text.trim().slice(0, 100)}`)
      }
    }
  }
  expect(found).toEqual([])
})

it('detects the retired labels it guards against', () => {
  const sample = '<template><UTabs :items="[{ label: \'Review candidates\' }]" /><p>Standalone</p><USelect aria-label="Origin" /></template>\n<script setup lang="ts">\nconst empty = \'No candidates match\'\n</script>'
  expect(visibleTexts('sample.vue', sample).filter(text => retired.test(text))).toEqual(['No candidates match', 'Review candidates', 'Standalone', 'Origin'])
})
