import fs from 'node:fs'
import path from 'node:path'
import { parseRequest } from '../../../scripts/lib/requests.mjs'
import { assertUnlinkedPath } from '../../../scripts/lib/copy-diff.mjs'
import { readBoundedFile } from '../../../scripts/lib/hashing.mjs'
import type { RequestSummary } from '#shared/types/pitbox'

// The CLI list contains pending requests only. Read persisted decisions without
// exposing proposal contents or writing a second source of request state.
export function requestDecisions(root: string): RequestSummary[] {
  const dir = path.join(root, 'registry', '_requests')
  assertUnlinkedPath(dir)
  if (!fs.existsSync(dir)) return []
  const decisions: RequestSummary[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    const file = path.join(dir, entry.name)
    try {
      assertUnlinkedPath(file)
      const request = parseRequest(readBoundedFile(file, 'utf8', dir), entry.name)
      if (!request || request.id !== entry.name.slice(0, -5) || !['approved', 'denied'].includes(request.status)) continue
      const { id, skill, action, targets, reason, requested_at, requested_by, status, decided_at } = request
      decisions.push({ id, skill, action, targets, reason, requested_at, requested_by, status, decided_at })
    } catch { /* A removed, invalid, linked or oversized record is not a displayable decision. */ }
  }
  return decisions.sort((a, b) => (Date.parse(b.decided_at || '') || 0) - (Date.parse(a.decided_at || '') || 0))
}
