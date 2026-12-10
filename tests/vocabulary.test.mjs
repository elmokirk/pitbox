import { globSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { uiFiles, uiViolations } from './fixtures/ui-copy.mjs'
import { lifecycleLabel } from '../ui/app/utils/view/lifecycle.ts'

const docsFiles = globSync('docs/site/**/*.md').map(file => file.replaceAll('\\', '/')).sort()
const proseFiles = ['README.md', ...docsFiles, ...globSync('plugins/**/skills/*/SKILL.md')]
const oldAgentWord = /\bharness(?:es)?\b/i
const contractToken = /\bpitbox harness\b|--harness\b|\bharness-(?:audit|adoption)\b|\bharnesses\.(?:md|yaml)\b/g

function prose(source) {
  return source
    .replace(/^ {0,3}(`{3,}|~{3,}).*\r?\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm, blank)
    .replace(/`+[^`\n]+`+|\]\([^\n)]*\)/g, '')
}

function blank(value) {
  return value.replace(/[^\r\n]/g, ' ')
}

function usesOldAgentWord(copy) {
  return oldAgentWord.test(copy.replace(contractToken, ''))
}

function violations(files, extract, forbidden) {
  return files.flatMap(file => violationsInSource(file, extract(readFileSync(file, 'utf8')), forbidden))
}

function violationsInSource(file, source, forbidden) {
  return source.split('\n').flatMap((line, index) =>
    forbidden(line) ? [`${file}:${index + 1}: ${line.trim()}`] : [])
}

test('published prose uses Agent wording outside technical examples', () => {
  expect(violations(proseFiles, prose, usesOldAgentWord)).toEqual([])
})

const oldLifecycleWord = /\b(?:staged|staging|inactive|in[\s\p{Pd}]+progress)\b/iu
const lifecycleLiterals = [
  '`refusing to ingest: staging destination is inside the source`',
  '`Staged file unavailable`',
  'generated private projection was staged',
  'staged publishing',
]

const docsExceptionsOwnedBy54_03 = {
  'reference/troubleshooting.md': [
    '`skills/in-progress/inbox/`',
    '`skills/in-progress/<category>/`',
  ],
  'how-to/troubleshoot.md': ['Nothing is staged or installed for that blocked Skill.'],
  'reference/json-contract.md': ['| `all-collided` | Every unit collided; nothing staged |'],
}

function lifecycleProse(source) {
  let copy = source.replace(/<!--[^]*?-->/g, blank)
  for (const literal of lifecycleLiterals) copy = copy.replaceAll(literal, blank)
  return copy
    .replace(/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm,
      (fence, _marker, language) => language.trim() === 'mermaid' ? fence : blank(fence))
    .replace(/\]\([^\n)]*\)/g, blank)
}

test('published documentation uses Inbox and sync eligibility vocabulary', () => {
  const findings = docsFiles.flatMap(file => {
    const page = file.slice('docs/site/'.length)
    let copy = lifecycleProse(readFileSync(file, 'utf8'))
    for (const phrase of docsExceptionsOwnedBy54_03[page] ?? []) {
      copy = copy.replace(phrase, blank)
    }
    return violationsInSource(file, copy, line => oldLifecycleWord.test(line))
  })
  expect(findings).toEqual([])
})

test.each(['STAGED!', 'staging', 'inactive', 'in\tprogress', 'in-progress'])('rejects %s in Skill instructions', word => {
  const copy = '**Review** the `' + word + '` Skill before installing it.'
  expect(violationsInSource('guide.md', lifecycleProse(copy), line => oldLifecycleWord.test(line))).toHaveLength(1)
})

test('UI copy uses Agent, Inbox and Off vocabulary', () => {
  const files = uiFiles.map(file => file.replaceAll('\\', '/'))
  const findings = files.flatMap(file => uiViolations(file, readFileSync(file, 'utf8')))
  expect(findings).toEqual([])
})

test.each([
  ['options.ts', "const options = [{ label: 'harness', value: 'agents' }]"],
  ['options.ts', "const options = [{ label: ready ? 'harness' : 'Agent', value: 'agents' }]"],
  ['Panel.vue', '<p>Lifecycle stays unchanged.</p>'],
  ['Panel.vue', '<UInput placeholder="Choose a HARNESS" />'],
  ['Panel.vue', "<UButton :aria-label=\"ready ? 'in-progress' : 'Ready'\" />"],
  ['Panel.vue', "<p>{{ 'staged' }}</p>"],
  ['actions.ts', "toast.add({ title: 'staged' })"],
  ['actions.ts', "throw new Error('lifecycle')"],
  ['actions.ts', "const result = { message: 'Still IN PROGRESS.' }"],
  ['Panel.vue', '<UModal title="Action results" />'],
  ['Panel.vue', "<UModal :title=\"done ? ' ACTION\tRESULTS! ' : 'Review'\" />"],
  ['Panel.vue', '<h2>Action-results.</h2>'],
])('rejects visible jargon in %s (%s)', (file, source) => {
  expect(uiViolations(file, source)).toHaveLength(1)
})

test.each([
  ['settings.ts', "const settings = { harness: 'claude-code', value: 'lifecycle' }"],
  ['settings.ts', 'const json = {"harness": "claude-code"}'],
  ['commands.ts', "const flag = '--harness'"],
  ['Panel.vue', '<code>pitbox install --harness claude-code</code>'],
  ['Panel.vue', "<UButton v-if=\"mode === 'lifecycle'\" label=\"Show status\" />"],
  ['Panel.vue', "<p>{{ item[column as 'author' | 'lifecycle'] }}</p>"],
  ['Panel.vue', "<p>{{ mode === 'lifecycle' ? 'Status' : 'Agent' }}</p>"],
  ['Panel.vue', "<script setup>import { lifecycleLabel } from './view/lifecycle'</script>"]
])('allows technical vocabulary in %s (%s)', (file, source) => {
  expect(uiViolations(file, source)).toEqual([])
})

test('Skill status labels distinguish Inbox, Off, Active and Retired', () => {
  expect(lifecycleLabel('inbox')).toBe('Inbox')
  expect(lifecycleLabel('active', false)).toBe('Off')
  expect(lifecycleLabel('active')).toBe('Active')
  expect(lifecycleLabel('deprecated')).toBe('Retired')
})
