import type { RegistrySkill } from '#shared/types/pitbox'
export function packPublishCommand(name: string, visibility: 'private' | 'public' = 'private') { return `pitbox pack publish ${name} --repo <owner>/<repo>${visibility === 'public' ? ' --public' : ''}` }
export function packAgentPrompt(name: string) { return `Use Pitbox to publish the Pack "${name}" to GitHub. Ask me for the repository owner and name, and ask me "private or public?" (private unless I say public). Run "pitbox pack publish ${name} --repo <owner>/<repo>" (add --public only if I said public), show me the preview, and apply it only after my confirmation.` }
// Same rule as the CLI: owner/name with letters, digits, "-", "_" or "." only.
export function validRepo(value: string) { return value.length <= 140 && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(value) && !/\/(?:\.+|.*\.git)$/i.test(value) }
export function filterPackMembers(skills: RegistrySkill[], members: string[], query: string, selectedOnly: boolean) {
  const search = query.trim().toLowerCase()
  return skills.filter(skill => (!selectedOnly || members.includes(skill.name)) && `${skill.name} ${skill.description || ''}`.toLowerCase().includes(search))
}
