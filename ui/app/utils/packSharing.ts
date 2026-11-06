import type { RegistrySkill } from '#shared/types/pitbox'
export function packExportCommand(name: string) { return `pitbox pack export ${name} --repo <owner>/<repo> --out ./${name}-pack` }
export function packAgentPrompt(name: string) { return `Use Pitbox to publish the Pack "${name}" to GitHub. Ask me for the repository owner, name and visibility, run "pitbox pack export ${name} --repo <owner>/<repo> --out <folder>" and show me the preview, then after my confirmation create the repository with gh and push it.` }
export function filterPackMembers(skills: RegistrySkill[], members: string[], query: string, selectedOnly: boolean) {
  const search = query.trim().toLowerCase()
  return skills.filter(skill => (!selectedOnly || members.includes(skill.name)) && `${skill.name} ${skill.description || ''}`.toLowerCase().includes(search))
}
