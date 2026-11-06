import { isSkillName } from '#shared/constants'

export const SOURCE_GUIDANCE = 'Paste a GitHub or skills.sh link, or upload the file with "Or upload a file" below.'

/** Parse a small command grammar as data. Never evaluate pasted commands. */
export function parseSourceInput(input: string): { source: string; skill?: string } {
  if (input.length > 2200 || /[;|&`$<>\\\r\n"'#]/.test(input)) throw new Error(SOURCE_GUIDANCE)
  const tokens = input.trim().split(/\s+/)
  let offset = 0
  if (tokens[0] === 'npx') offset = tokens[1] === '-y' ? 4 : 3
  else if (tokens[0] === 'pnpm') offset = 4
  else if (tokens[0] === 'bunx') offset = 3
  if (offset) {
    const prefix = tokens.slice(0, offset).join(' ')
    if (!['npx skills add', 'npx -y skills add', 'pnpm dlx skills add', 'bunx skills add'].includes(prefix)) throw new Error(SOURCE_GUIDANCE)
  }
  const args = tokens.slice(offset)
  if (args.length !== 1 && !(offset && args.length === 3 && args[1] === '--skill' && isSkillName(args[2]))) throw new Error(SOURCE_GUIDANCE)
  let source = args[0] || ''
  if (/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\/[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(source)) source = `https://github.com/${source}`
  let url: URL
  try { url = new URL(source) } catch { throw new Error(SOURCE_GUIDANCE) }
  if (url.protocol !== 'https:' || !['github.com', 'www.github.com', 'raw.githubusercontent.com', 'skills.sh', 'www.skills.sh'].includes(url.hostname) || url.username || url.password || url.port || source.length > 2048 || /\s/.test(source)) throw new Error(SOURCE_GUIDANCE)
  return { source, ...(args[2] ? { skill: args[2] } : {}) }
}
