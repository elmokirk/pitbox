import type { RegistrySkill } from '#shared/types/pitbox'
import { isLibraryRoot } from '../utils/skillFacets'

export function useSkillSelection(scope: 'skills' | 'inbox' = 'skills') {
  const names = useState<string[]>(scope === 'inbox' ? 'selected-inbox-skills' : 'selected-skills', () => [])
  function toggle(skill: RegistrySkill, rows: RegistrySkill[]) {
    if (names.value.includes(skill.name)) {
      names.value = names.value.filter(n => n !== skill.name)
      return
    }
    const incompatible = rows.filter(row => row.library && row.library === (isLibraryRoot(skill) ? skill.name : skill.library) &&
      (isLibraryRoot(skill) ? !isLibraryRoot(row) : isLibraryRoot(row))).map(row => row.name)
    names.value = [...names.value.filter(n => !incompatible.includes(n)), skill.name]
  }
  function toggleAll(rows: RegistrySkill[]) {
    const filtered = new Set(rows.map(row => row.name))
    const all = rows.length > 0 && rows.every(row => names.value.includes(row.name))
    names.value = all ? names.value.filter(name => !filtered.has(name)) : [...new Set([...names.value, ...filtered])]
  }
  function clear() { names.value = [] }
  return { names, toggle, toggleAll, clear }
}
