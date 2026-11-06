import { computed } from 'vue'
import type { ActionPreview, UpdateCheckRow } from '#shared/types/pitbox'

// Nuxt client state survives navigation, never browser storage or a background check.
export function useUpdateCheck() {
  const last = useState<ActionPreview | null>('upstream-update-check', () => null)
  const names = computed(() => (last.value?.plan as UpdateCheckRow[] || []).filter(row => row.changed).map(row => row.target))
  return { last, names }
}
