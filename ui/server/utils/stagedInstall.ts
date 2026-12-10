import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { loadWorkspace } from '../../../scripts/lib/workspace.mjs'
import { hashTree, skipSkillCopyEntry } from '../../../scripts/lib/hashing.mjs'
import { directoryIdentity, isOwnTarget } from '../../../scripts/lib/harness-paths.mjs'
import type { ActionIntent } from '#shared/types/pitbox'

type InstallIntent = Extract<ActionIntent, { kind: 'manageInstall' | 'manageRemove' }>
type Target = { id: string; destination: string; available: boolean; visible_to: string[] }
// A staged Skill has no CLI sync plan yet. Bind approval to its complete source,
// manifest (except lifecycle), and still-empty physical destinations. The native
// CLI creates and checks its own plan reference after activation, before writing.
export function stagedInstallPreview(root: string, intent: InstallIntent, targets: Target[]) {
  const records = loadWorkspace(root, { withBundleHashes: false })
  const fingerprints: string[] = []
  const plan = intent.names.flatMap(name => {
    const skill = records.find((record: any) => record.manifest?.name === name)
    if (!skill || !['inbox', 'active'].includes(skill.manifest.lifecycle) || skill.manifest.runtime_scope !== 'portable') throw new Error('Skill cannot be activated and installed')
    const unit = records.filter((record: any) => record.dir === skill.dir || record.dir.startsWith(skill.dir + path.sep))
    const manifests = new Set(unit.map((record: any) => record.manifestPath))
    const readFile = (file: string) => {
      const bytes = fs.readFileSync(file)
      return manifests.has(file)
        ? Buffer.from(bytes.toString('utf8').replace(/^lifecycle:[ \t]*(inbox|active)(?=[ \t]*\r?$)/m, 'lifecycle: active'))
        : bytes
    }
    return intent.targets.map(id => {
      const target = targets.find(target => target.id === id)
      if (!target?.available || !target.visible_to.some(id => skill.manifest.targets?.includes(id))) throw new Error('Install target unavailable or incompatible')
      fingerprints.push(hashTree(skill.dir, { readFile, skip: isOwnTarget(id) ? undefined : skipSkillCopyEntry }) as string)
      const destination = path.join(target.destination, name)
      // Never turn a newly appearing copy into an unreviewed overwrite or refresh.
      try { fs.lstatSync(destination); throw new Error('Install destination changed; review again') }
      catch (error: any) { if (error.code !== 'ENOENT') throw error }
      return { type: 'install', target: id, name, destination, real_destination: directoryIdentity(target.destination), shared_with: target.visible_to }
    })
  })
  const plan_ref = createHash('sha256').update(JSON.stringify({ intent, fingerprints, plan })).digest('hex')
  return { plan, plan_ref, warnings: [], intent }
}
