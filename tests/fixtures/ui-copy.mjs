import { globSync } from 'node:fs'

export const uiFiles = ['ui/app/**/*.vue', 'ui/app/**/*.ts'].flatMap(pattern => globSync(pattern))
const oldAgentWord = /\bharness(?:es)?\b/i
const oldStatusWord = /\b(?:staged|in[ -]progress|lifecycle)\b/i
const genericResultsTitle = /^\s*action[\s\p{Pd}]+results[\s\p{P}]*$/iu
const contractKey = /^(?:harness(?:es)?|staged|in-progress|lifecycle)$/
const contractToken = /\bpitbox harness\b|--harness\b|\bharness-(?:audit|adoption)\b|\bharnesses\.(?:md|yaml)\b/g
const visibleField = /^(?:label|title|description|placeholder|aria-label|alt|message|text|body|reason|hint)$/
const visibleAttribute = /^(?:[\w-]+-)?(?:label|title|description|placeholder|alt)$/

function usesOldAgentWord(copy) {
  return oldAgentWord.test(copy.replace(contractToken, ''))
}

function forbiddenUiCopy(copy, visible) {
  const text = copy.replace(/\$\{[^}]*\}/g, '')
  const prose = text.replace(/\bpitbox harness\b|--harness\b/g, '')
  return genericResultsTitle.test(text) || oldStatusWord.test(text) || (visible ? oldAgentWord.test(prose) : usesOldAgentWord(text))
}

function codeFindings(source, visible, forbidden, literal, attribute) {
  return [...source.matchAll(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(["'\x60])((?:\\[\s\S]|(?!\1)[\s\S])*?)\1/g)]
    .flatMap(match => {
      const [, quote, value] = match
      if (!quote) return []
      const before = source.slice(0, match.index)
      const after = source.slice(match.index + match[0].length)
      if (literal) return literal(value, before, after, attribute) ? [match.index] : []
      if (/\bfield\(\w+,\s*$/.test(before)) return []
      if (/(?:^|[{,])\s*$/.test(before) && /^\s*:/.test(after)) return []
      if (/\b(?:as|from)\s*$/.test(before) || /\bas\s+['"][\w-]+['"](?:\s*\|\s*['"][\w-]+['"])*\s*\|\s*$/.test(before)) return []
      if (/(?:===?|!==?)\s*$/.test(before) || /^\s*(?:===?|!==?)/.test(after)) return []
      const field = before.match(/(?:^|[{\s,])(['"]?)([\w-]+)\1\s*:\s*(?:[^,;{}\r\n]*\?\s*[^,;{}\r\n]*)?$/)?.[2]
      const isVisible = visible || visibleField.test(field ?? '') ||
        /\b(?:Error|toast(?:\.(?:add|error|info|success|warning))?)\s*\(\s*$/.test(before) ||
        /\b(?:message|error|title|label)\s*(?:\.value\s*)?=\s*$/.test(before)
      if ((!isVisible && contractKey.test(value)) || !forbidden(value, isVisible)) return []
      return [match.index]
    })
}

function templateFindings(source, forbidden, literal) {
  const findings = []
  const scanCode = (code, offset, visible, name) => {
    findings.push(...codeFindings(code, visible, forbidden, literal, name).map(index => offset + index))
  }
  const scanText = (text, offset) => {
    findings.push(...[...text.matchAll(/[^\r\n]+/g)]
      .filter(match => forbidden(match[0], true)).map(match => offset + match.index))
  }
  let cursor = 0
  const markup = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>([\s\S]*?)<\/\1>|\{\{([\s\S]*?)\}\}|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/g
  for (const match of source.matchAll(markup)) {
    const [tag, block, code, interpolation] = match
    scanText(source.slice(cursor, match.index), cursor)
    cursor = match.index + tag.length
    if (block === 'script') scanCode(code, match.index + tag.indexOf('>') + 1)
    if (interpolation !== undefined) scanCode(interpolation, match.index + 2, true)
    if (block || interpolation !== undefined || tag.startsWith('<!--')) continue
    for (const attr of tag.matchAll(/\s([:@\w.-]+)\s*=\s*(["'])([\s\S]*?)\2/g)) {
      const [attribute, name, quote, value] = attr
      const offset = match.index + attr.index + attribute.indexOf(quote) + 1
      const visible = visibleAttribute.test(name.replace(/^:/, ''))
      if (/^[:@]|^v-/.test(name)) scanCode(value, offset, visible, name)
      else if (visible || (literal && name !== 'color')) scanText(value, offset)
    }
  }
  scanText(source.slice(cursor), cursor)
  return findings
}

export function uiViolations(file, source, forbidden = forbiddenUiCopy, literal) {
  const findings = file.endsWith('.vue') ? templateFindings(source, forbidden, literal) : codeFindings(source, false, forbidden, literal)
  const lines = source.split('\n')
  const lineIndices = new Set(findings.map(index => source.slice(0, index).split('\n').length - 1))
  return [...lineIndices].map(index => [file, index + 1, ' ' + lines[index].trim()].join(':'))
}
