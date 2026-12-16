import { promises as fs } from 'node:fs'
import path from 'node:path'
import { bundleRelativePath } from '../../../scripts/lib/skill-files.mjs'
import { assertUnlinkedPath } from '../../../scripts/lib/copy-diff.mjs'
import { removePath } from '../../../scripts/lib/fs-safe.mjs'
import { editText } from '../../../scripts/commands/edit.mjs'
import { actionArgs, runSkillctl, WORKSPACE, type RunOptions } from './pitbox'

// Temporary proposal bytes are never ingestion sources. A fresh file per call is
// deleted even when the CLI rejects a stale plan or a security finding.
export async function runAction(input: unknown, suffix: string[], timeout: number, options: RunOptions = {}) {
  const built = await actionArgs(input)
  const { intent, args } = built
  if (intent.kind !== 'edit') return { ...built, result: await runSkillctl([...args, ...suffix], timeout,
    intent.kind === 'editDescription', undefined, undefined,
    intent.kind === 'activateBatch' && 'names' in intent ? intent.names : undefined, options) }
  let temporary: string | undefined
  try {
    bundleRelativePath(intent.file)
    editText(Buffer.from(intent.content, 'utf8'))
    const registry = path.join(WORKSPACE, 'registry'), base = path.join(registry, '_edits')
    assertUnlinkedPath(base)
    await fs.mkdir(base, { recursive: true })
    assertUnlinkedPath(base)
    temporary = await fs.mkdtemp(path.join(base, 'content-'))
    const file = path.join(temporary, 'content.txt')
    await fs.writeFile(file, intent.content, { flag: 'wx', mode: 0o600 })
    const result = await runSkillctl([...args, '--content-file', file, ...suffix], timeout, true, undefined, undefined, undefined, options)
    return { ...built, result }
  } finally { if (temporary) removePath(temporary, { recursive: true, force: true }) }
}
