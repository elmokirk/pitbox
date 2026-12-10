<script setup lang="ts">
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import { useOperations } from '../../composables/useOperations'
import PackMemberTable from './PackMemberTable.vue'
import type { Pack, RegistrySkill } from '#shared/types/pitbox'
import OverlapDisclosure from '../skills/OverlapDisclosure.vue'
import { toggleItem } from '../../utils/view/toggleItem'
import { PACK_NAME_PATTERN, PACK_NAME_GUIDANCE, composePackDescription, initialWizardMembers, isValidPackName } from '../../utils/packWizard'

const props = defineProps<{ selected: string[]; skills: RegistrySkill[]; busy: boolean }>()
const emit = defineEmits<{ save: [pack: Pack]; cancel: [] }>()
const { current } = useOperations()
const name = ref('')
const description = ref('')
const notes = ref('')
const members = ref<string[]>(initialWizardMembers(props.selected))
const overlapMembers = ref<string[]>([...members.value])
const nameTouched = ref(false)
const knownNames = computed(() => new Set(props.skills.map(skill => skill.name)))
const nameError = computed(() => {
  if (!name.value.trim()) return 'A pack name is required.'
  return isValidPackName(name.value) ? '' : PACK_NAME_GUIDANCE
})
const missing = computed(() => members.value.filter(member => !knownNames.value.has(member)))
function toggle(member: string) {
  members.value = toggleItem(members.value, member)
  overlapMembers.value = [...members.value]
}
function save() {
  if (current.value || props.busy || !isValidPackName(name.value) || !members.value.length) return
  emit('save', { name: name.value.trim(), description: composePackDescription(description.value, notes.value), members: [...members.value] })
}
</script>

<template>
  <form class="grid gap-5" @submit.prevent="save">
    <p class="text-xs text-muted">A pack saves membership only. It never installs, activates or deletes its Skills. Review happens before anything is written.</p>
    <div class="grid gap-4">
      <UFormField label="Pack name" :description="PACK_NAME_GUIDANCE" required :error="nameTouched && nameError ? nameError : undefined">
        <UInput v-model="name" class="w-full" :pattern="PACK_NAME_PATTERN" :title="PACK_NAME_GUIDANCE" :maxlength="128" placeholder="your-pack" @blur="nameTouched = true" />
      </UFormField>
      <UFormField label="Description"><UInput v-model="description" class="w-full" placeholder="What belongs in this pack?" /></UFormField>
    </div>
    <UFormField label="Notes (optional)">
      <UInput v-model="notes" class="w-full" placeholder="e.g. intended repository or prefix (publish it later from the Pack page)" />
    </UFormField>
    <fieldset>
      <legend class="text-sm font-medium mb-1">Members ({{ members.length }})</legend>
      <PackMemberTable v-model="members" :skills="skills" :busy="busy" @update:model-value="overlapMembers = [...$event]" />
      <p v-if="missing.length" class="sb-notice">Missing members are marked red. Remove them to repair this pack.</p><UButton v-for="member in missing" :key="member" :label="member" variant="link" @click="toggle(member)" />
      <p v-if="!members.length" class="text-xs text-muted">No members: the pack needs at least one Skill.</p>
    </fieldset>
    <OverlapDisclosure class="text-sm text-muted" summary="Similar Skills in this Pack" :pack="true" :members="overlapMembers" />
    <div class="flex justify-end gap-2"><UButton type="button" color="neutral" variant="outline" label="Cancel" @click="emit('cancel')" /><WorkspaceActionTooltip write v-slot="{ busy: operationBusy }"><UButton type="submit" :disabled="operationBusy || busy || !isValidPackName(name) || !members.length" label="Review new pack" /></WorkspaceActionTooltip></div>
  </form>
</template>

<style scoped>
.member-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; margin: 0 6px 6px 0; border: 1px solid var(--sb-line); border-radius: 999px; font-size: 12px; overflow-wrap: anywhere; }
legend { margin-bottom: 4px; }
</style>
