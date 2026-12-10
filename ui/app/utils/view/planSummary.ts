import { brandFor } from '../agentBrands'

export function planSummary(value: unknown) {
  const entry = value && typeof value === 'object' ? value as Record<string, any> : {}
  const target = String(entry.target || entry.name || 'this item')
  const [targetName, agent] = target.split(' -> ')
  const name = String(entry.name || targetName)
  const tool = brandFor(agent || target).label
  const type = entry.type || entry.action
  const members = entry.pack?.members || entry.skills || []
  const count = Array.isArray(members) ? members.length : 0
  const skills = `${count} Skill${count === 1 ? '' : 's'}`
  switch (type) {
    case 'pack-create': return `Create Pack ${target} with ${skills}`
    case 'pack-update': return `Update Pack ${target} to contain ${skills}`
    case 'pack-delete': return `Delete Pack ${target}; keep its Skills`
    case 'repo-create': return `Create a ${entry.detail || 'private repository'} ${target.replace(/^github:/, '')} on GitHub and push the Pack`
    case 'push': return `Push a new commit of the Pack to ${target.replace(/^github:/, '')}`
    case 'copy': return `Copy Skill ${target} into the Pack${entry.detail ? `: ${entry.detail}` : ''}`
    case 'reference': return `Reference Skill ${target}${entry.detail ? `: ${entry.detail}` : ''}`
    case 'replace-divergent': return `Replace the installed ${name} in ${tool} with the workspace version; review the backup destination below`
    case 'apply': return `Apply reviewed files to ${target}: ${entry.detail || 'inspect the listed files'}`
    case 'activate': return entry.enabled === true ? `Turn on Skill ${target} without installing it` : `Activate Skill ${target}`
    case 'provenance': return Array.isArray(entry.fields?.labels) ? `Set tags of ${target}: ${entry.fields.labels.join(', ') || 'no tags'}` : `Update provenance of ${target}`
    case 'lifecycle': return `Turn off Skill ${target} after removing its installations`
    case 'deinstall': case 'unsync': case 'uninstall': return `Remove Skill ${name} from ${tool}`
    case 'delete-folder': return `Delete Skill ${name} from the workspace${entry.detail ? ` (${entry.detail})` : ''}; Git history keeps committed versions`
    case 'already-absent': return `Skill ${name} is already absent from ${tool}`
    case 'already-installed': return `Skill ${name} is already installed in ${tool}`
    case 'install': case 'sync': return `Install Skill ${name} in ${tool}`
    case 'skip': return `Skip installation of Skill ${name} in ${tool}`
    case 'sync-batch': return `Install ${skills} in ${brandFor(target).label}`
    case 'stage': return `Add Skill ${target} to the workspace for review`
    case 'adopt': return `Copy Skill ${target} into the workspace for review; keep the installed source`
    case 'decision': return entry.skill
      ? `${entry.decision === 'deny' ? 'Deny' : 'Approve'} the ${entry.action} request for Skill ${entry.skill} from ${entry.requested_by}`
      : `Record the reviewed decision for request ${target}`
    default: return `Review proposed change for ${target}; open Details to inspect the plan entry`
  }
}
