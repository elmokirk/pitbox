interface Row { oldNumber?: number; newNumber?: number; oldText?: string; newText?: string; added?: boolean; removed?: boolean; context?: string }
// Defensive client bound in addition to the CLI's 400-line/file bound.
export function diffRows(hunks: string[]) {
  const lines: Row[] = []
  let count = 0, truncated = false
  for (const hunk of hunks.slice(0, 400)) {
    const text = hunk.split('\n')
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text[0] || '')
    if (!header) continue
    let old = Number(header[1]), next = Number(header[2])
    lines.push({ context: text[0] })
    let removalIndex = -1
    for (let i = 1; i < text.length; i++) {
      if (++count > 400) { truncated = true; break }
      const line = text[i] || '', content = line.slice(1, 8193)
      if (line.length > 8193) truncated = true
      if (line.startsWith('-')) {
        if (removalIndex < 0) removalIndex = lines.length
        lines.push({ oldNumber: old++, oldText: content, removed: true })
      }
      else if (line.startsWith('+')) {
        const previous = removalIndex >= 0 ? lines[removalIndex++] : undefined
        if (previous?.removed && previous.newNumber === undefined) Object.assign(previous, { newNumber: next++, newText: content, added: true })
        else lines.push({ newNumber: next++, newText: content, added: true })
      } else if (line.startsWith(' ')) { removalIndex = -1; lines.push({ oldNumber: old++, newNumber: next++, oldText: content, newText: content }) }
    }
    if (truncated) break
  }
  return { lines, truncated: truncated || hunks.length > 400 }
}
