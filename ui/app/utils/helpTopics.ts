export interface HelpSection { id: string; title: string; body?: string[]; list?: Array<[string, string]>; code?: string; legend?: 'lifecycle' | 'installation' | 'logos' }
export interface HelpTab { value: string; label: string; icon: string; sections: HelpSection[] }

export const INSTALLATION_HINTS: Record<string, string> = {
  in_sync: 'The installed copy matches your workspace.',
  missing: 'An Active Skill is not yet installed for an agent it is meant for.',
  older_copy: 'The installed version is older. Compare, then review installing the workspace version.',
  differs: 'The installed copy has no version and different content. Compare before choosing which copy to keep.',
  diverged: 'The installed copy has the same version but different content. Compare before choosing which copy to keep.',
  changed: 'The installed version is newer than the workspace version. Compare before choosing which copy to keep.',
  broken: 'The installed link no longer resolves. For managed Skills, review removal or installation through Manage in agents. Otherwise review the external folder manually.',
  invalid: 'The folder is not a valid Skill. Its tooltip explains why. For managed Skills, review removal through Manage in agents. Otherwise repair the external folder before bringing it into the workspace.',
  foreign: 'Found in an agent folder but not in your workspace yet. Bring it in to manage it.',
  not_installed: 'Not installed in this agent folder.'
}

export const AREAS: Array<[string, string]> = [
  ['engineering', 'Code, frameworks, databases, shaders, testing and build tooling.'],
  ['creative', 'Design, art direction, visual work, copy and web pages.'],
  ['business', 'Brand, marketing, campaigns, social media, sales and leads.'],
  ['knowledge', 'Research, learning, writing and reference material. Default when no other Area fits.'],
  ['productivity', 'Personal workflows, automation and everyday tools.'],
  ['pm', 'Project and product management: planning, specs, tickets.'],
  ['meta', 'Skills about Skills and agents: Pitbox itself, Skill authoring, agent setup.'],
  ['misc', 'Anything that fits none of the above.']
]

export const HELP_TABS: HelpTab[] = [
  {
    value: 'status', label: 'Status legend', icon: 'i-lucide-circle-help',
    sections: [
      { id: 'lifecycle', title: 'Skill status', body: ['Every Skill in your workspace has one status. Only Active Skills can be installed in agents. Turn off keeps the Skill in your workspace with status Off. Retired Skills are kept for reference and may still have installed copies.'], legend: 'lifecycle' },
      { id: 'installation', title: 'Installation states', body: ['The Installations page compares each installed copy with your workspace.'], legend: 'installation' },
      { id: 'logos', title: 'Agent logos', body: ['The Installations column of the Skills table shows one logo per agent folder.'], legend: 'logos' }
    ]
  },
  {
    value: 'workspace', label: 'Workspace and Areas', icon: 'i-lucide-folder-tree',
    sections: [
      { id: 'folders', title: 'Folder structure', body: ['Your workspace is the source of truth; agent folders only receive copies or links. Each Skill is a folder with SKILL.md (what the agent reads) and skill.yaml (Pitbox metadata).'], code: 'skills/\n  inbox/<area>/<skill>/   waiting for review: in your workspace, not installed\n  active/<area>/<skill>/        ready: can be installed in agents\nregistry/                       generated indexes, packs, request inbox, operations log\nprivate/local/                  backups and local state, never shared' },
      { id: 'areas', title: 'Areas', body: ['An Area is the folder a Skill is stored in. Pitbox picks it when a Skill comes in, from the name (for example brand-… goes to business, nuxt-… to engineering), otherwise knowledge.'], list: AREAS },
      { id: 'own-order', title: 'Your own grouping: tags', body: ['Areas are fixed in this version and cannot be changed in the UI, because moving a folder would break installed links. Use tags for your own grouping: open a Skill and edit its tags, or select several Skills and choose Actions › Edit tags. Filter by tags in the Skills table.'] },
      { id: 'change-history', title: 'Updated and Updated by', body: ['Show Updated and Updated by from the Skills column picker. Updated sorts by date; Updated by sorts and filters by the recorded actor. The Skill page shows the last change. Edits and tags record who changed the Skill; installation and status changes only enter the operations log. MCP names are reported by the client, not verified identities. Old entries show unknown (before v0.1). If a Skill changes after your preview, Pitbox refreshes the preview and asks you to review it again.'] },
      { id: 'by-hand', title: 'Working in the folders directly', body: ['Prefer editing in the UI: it shows a diff, bumps the version and keeps installed copies consistent. If you edit files by hand, run pitbox validate and refresh the Installations page afterwards. Do not rename or move Skill folders by hand; linked installations point at the folder path.'] }
    ]
  },
  {
    value: 'edit', label: 'What you can change', icon: 'i-lucide-pencil',
    sections: [
      { id: 'editable', title: 'Editable in the UI', list: [
        ['Description', 'Skill page › pencil next to the description. Bumps the patch version.'],
        ['Files', 'Skill page › Files. Edit SKILL.md and bundled files with a reviewed diff.'],
        ['Tags', 'Skill page › Tags, or Actions › Edit tags for several Skills.'],
        ['Installations', 'Manage in agents: choose agent folders per Skill. Untick a target to remove its copy; the review warns when the folder is shared.'],
        ['Status', 'Activate a Skill in Inbox. Turn off in all agents sets it to Off.'],
        ['Packs', 'Save a selection as a Pack; Packs never install anything by themselves.']
      ] },
      { id: 'read-only', title: 'Set by Pitbox', list: [
        ['Area', 'Chosen on import; see Workspace and Areas.'],
        ['Version', 'Increases automatically with every reviewed edit.'],
        ['Author and source', 'Recorded from the original source when a Skill comes in.'],
        ['Added', 'When the Skill entered your workspace.']
      ] },
      { id: 'review', title: 'Every change is reviewed', body: ['Each change first shows a plan: which files, folders and agents it touches. Nothing is written until you confirm, and the confirmation only applies to exactly that plan.'] }
    ]
  },
  {
    value: 'agents', label: 'Agents and folders', icon: 'i-lucide-plug',
    sections: [
      { id: 'targets', title: 'Where Skills are installed', body: ['An agent folder that links to another target is shown under that target.'], list: [
        ['Claude Code', 'Its own Skills folder, separate from the shared folder.'],
        ['General agents', 'One shared folder read by Codex, Grok Build, OpenCode and Pi. Removing a Skill there removes it for all of them.'],
        ['Pi, OpenCode, Grok Build', 'Their own folders, offered when the agent is installed on this computer.']
      ] },
      { id: 'requests', title: 'Agents asking for changes', body: ['Connected agents (Connect agents in the sidebar) can read active Skills and propose new ones or changes. An agent with only the MCP server queues requests; they wait in the Inbox until you approve or deny them, and approving applies the requested change in that step. An agent that also has a shell runs pitbox with your rights; your agent host\'s permission prompt is its gate. If an approved request could not apply, it offers Review activation, Review installation or Review removal.'] }
    ]
  }
]
