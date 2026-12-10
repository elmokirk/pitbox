import { computed, onMounted, type Ref } from 'vue'
import type { RegistrySkill } from '#shared/types/pitbox'

const STORAGE_KEY = 'pitbox:inbox-deselected'
/** Inbox review selection: every eligible Inbox Skill starts selected; only deselections are stored, so they survive a refresh. */
export function useInboxSelection(eligible: Ref<RegistrySkill[]>) {
  const deselected = useState<string[]>('inbox-deselected', () => [])
  onMounted(() => {
    try { const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); if (Array.isArray(stored)) deselected.value = stored.filter(name => typeof name === 'string') }
    catch { /* A corrupt entry only resets the deselections. */ }
  })
  const names = computed({
    get: () => { const skip = new Set(deselected.value); return eligible.value.filter(row => !skip.has(row.name)).map(row => row.name) },
    set: (value: string[]) => {
      const keep = new Set(value)
      const known = new Set(eligible.value.map(row => row.name))
      deselected.value = [...deselected.value.filter(name => !known.has(name)), ...[...known].filter(name => !keep.has(name))]
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(deselected.value)) } catch { /* Storage may be unavailable; the selection still works for this visit. */ }
    }
  })
  function toggle(skill: RegistrySkill) { names.value = names.value.includes(skill.name) ? names.value.filter(name => name !== skill.name) : [...names.value, skill.name] }
  function toggleAll(rows: RegistrySkill[]) {
    const scope = new Set(rows.map(row => row.name))
    const all = rows.length > 0 && rows.every(row => names.value.includes(row.name))
    names.value = all ? names.value.filter(name => !scope.has(name)) : [...new Set([...names.value, ...scope])]
  }
  function clear(rows: RegistrySkill[] = eligible.value) { const scope = new Set(rows.map(row => row.name)); names.value = names.value.filter(name => !scope.has(name)) }
  return { names, toggle, toggleAll, clear }
}
