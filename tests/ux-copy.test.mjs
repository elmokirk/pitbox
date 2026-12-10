import { globSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { uiFiles, uiViolations } from './fixtures/ui-copy.mjs'

const genericError = /^\s*(?:error|something went wrong|failed|unknown error)\s*[.!\u2026:]*\s*$/i
function genericUiLiteral(file, value, before, after, attribute) {
  if (!genericError.test(value)) return false
  if (value === 'error') {
    if (attribute === ':color' || /\bcolor[?:]*\s*:\s*$|\bcolor\s*===?\s*$|\bcolor\s*:[^,;\n]*\?\s*['"]\w+['"]\s*:\s*$/.test(before)) return false
    if (/\b(?:auditState\.value|state)\s*[!=]==?\s*$/.test(before)) return false
    if (/\bfield\(\w+,\s*$/.test(before) || /^\s+in props?\.|^\s+in scan\b/.test(after)) return false
    if (/['"](?:success|warning|info|busy)['"]\s*\|\s*$/.test(before)) return false
    if (file.endsWith('/ImportStatusBadge.vue') && /const color = computed\([^\n]+\?\s*$/.test(before)) return false
    if (file.endsWith('/severity.ts') && /case 'critical': return\s*$/.test(before)) return false
    if (file.endsWith('/lifecycle.ts') && /deprecated:\s*$/.test(before)) return false
    if (file.endsWith('/useAuditObservation.ts') && /\? 'busy' :\s*$|if \(refreshError\.value\) return\s*$/.test(before)) return false
  }
  if (value === 'failed' && /\b(?:phase|verification)(?:\.value)?\s*={1,3}\s*$|'verified'\s*\|\s*$/.test(before)) return false
  return true
}

function genericUiFindings(file, source) {
  return uiViolations(file, source, value => genericError.test(value), (value, before, after, attribute) =>
    genericUiLiteral(file, value, before, after, attribute))
}

const importCopy = 'ui/app/pages/skills/import.vue'

function scriptMessages(source) {
  const messages = []
  for (const match of source.matchAll(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(?:\bmessage|(['"])message\1)\s*:\s*(['"\x60])([^\r\n]*?)\2/g)) {
    if (genericError.test(match[3] ?? '')) messages.push(match[0])
  }
  return messages
}

function findings(scan) {
  return uiFiles.flatMap(path => {
    const file = path.replaceAll('\\', '/')
    return scan(file, readFileSync(file, 'utf8'))
  })
}

test('UI copy avoids bare generic errors', () => {
  expect(findings(genericUiFindings)).toEqual([])
})

test('visible UI text uses the shared vocabulary', () => {
  expect(findings(uiViolations)).toEqual([])
})

const actionJargon = /\b(?:receipts?|observed\s+state|inventory)\b/i
const actionCopyFindings = (file, source) => uiViolations(file, source, value => actionJargon.test(value.replace(/\$\{[^}]*\}/g, '')))

test('action copy uses plain language', () => {
  expect(findings(actionCopyFindings)).toEqual([])
})

test.each([
  '<p>RECEIPT!</p>',
  '<button aria-label="Refresh Inventory">Refresh</button>',
  '<p>Check the observed   state.</p>',
  "<script setup>const message = 'No receipt received.'</script>",
])('detects internal action terms in %s', source => {
  expect(actionCopyFindings('Panel.vue', source)).toHaveLength(1)
})

test('import copy avoids internal jargon', () => {
  expect(uiViolations(importCopy, readFileSync(importCopy, 'utf8'))).toEqual([])
})

test('scripts avoid bare generic error messages', () => {
  const findings = globSync('scripts/**/*.{mjs,cjs,js}').flatMap(file =>
    scriptMessages(readFileSync(file, 'utf8')).map(message => `${file}: ${message}`))
  expect(findings).toEqual([])
})

test.each(['Error', 'Something went wrong', 'Failed', 'Unknown error'])('detects bare error copy %s', (message) => {
  expect(genericUiFindings('Panel.vue', `<p>${message}</p>`)).toHaveLength(1)
  expect(scriptMessages(`const error = { code: 'failed', "message": '${message}' }`)).toHaveLength(1)
  expect(scriptMessages(`// message: '${message}'\nconst result = { code: 'failed', message: '${message} to read Skill files' }`)).toEqual([])
})

test.each([
  "<script setup>const error = ref('Unknown error')</script><p>{{ error }}</p>",
  '<script setup>const copy = computed(() => { return "  sOmEtHiNg WeNt WrOnG  " })</script>',
  "<script setup>const copy = 'Failed'; toast.add({ title: copy })</script>",
])('detects a generic error literal in %s', source => {
  expect(genericUiFindings('Panel.vue', source)).toHaveLength(1)
})

test.each(['  eRrOr.  ', ' Something went wrong! ', ' Failed\u2026 ', ' Unknown error: ', 'Something went wrong...', ' Failed... ', 'Error!!'])('detects punctuated error copy %s', (message) => {
  expect.soft(genericUiFindings('Panel.vue', `<p>${message}</p>`)).toHaveLength(1)
  expect.soft(genericUiFindings('Panel.vue', `<script setup>const message = ref('${message}')</script><p>{{ message }}</p>`)).toHaveLength(1)
  expect.soft(scriptMessages(`const result = { message: '${message}' }`)).toHaveLength(1)
})

test('distinguishes rendered AdoptionResultTable copy from a badge color', () => {
  const file = 'ui/app/components/skills/AdoptionResultTable.vue'
  const message = "<script setup>const message = computed(() => problem ? 'error' : 'Ready')</script><p>{{ message }}</p>"
  const badge = "<UBadge :color=\"level === 'high' ? 'error' : 'neutral'\">High</UBadge>"
  expect.soft(genericUiFindings(file, message)).toHaveLength(1)
  expect.soft(genericUiFindings(file, badge)).toEqual([])
})

test('allows a ternary colour value but still flags ternary text', () => {
  const file = 'ui/app/utils/view/example.ts'
  expect.soft(genericUiFindings(file, "return { text: 'Stopped', color: partial ? 'warning' : 'error' }")).toEqual([])
  expect.soft(genericUiFindings(file, "return { text: partial ? 'Stopped' : 'error', color: 'warning' }")).toHaveLength(1)
})

test('tests and docs contain no accidental PowerShell host substitutions', () => {
  const marker = ['System', 'Management', 'Automation'].join('.')
  const files = globSync('{tests,docs}/**/*.{mjs,cjs,js,ts,md,json,yaml,yml,ps1,sh}')
  expect(files.filter(file => readFileSync(file, 'utf8').includes(marker))).toEqual([])
})

test('UI and documentation text contains no UTF-8 mojibake', () => {
  const sources = ['ui/**/*.{vue,ts,mjs,js,css,md,json}', 'docs/site/**/*.md']
    .flatMap(pattern => globSync(pattern, { exclude: ['**/node_modules/**', '**/.nuxt/**', '**/.output/**', '**/test-results/**'] }))
  const broken = /(?:\ufffd|\u00e2[\u0080-\u009f\u20ac]|\u00c3|\u00c2[\u0080-\u00bf])/
  expect(sources.filter(file => broken.test(readFileSync(file, 'utf8')))).toEqual([])
})
