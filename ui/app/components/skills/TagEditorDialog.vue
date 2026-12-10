<script setup lang="ts">
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import type { RegistryResponse } from '#shared/types/pitbox'
import ActionPlanDialog from '../actions/ActionPlanDialog.vue'
import { useActionPlan } from '../../composables/useActionPlan'
import { changedLabels, validateLabels, tagVocabulary, sessionTagVocabulary } from '../../utils/skillTags'
import TagInput from './TagInput.vue'
const props = defineProps<{ names: string[] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()
const { data } = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
const current = computed(() => Object.fromEntries(props.names.map(name => [name, data.value?.skills.find(skill => skill.name === name)?.labels || []])))
const draft = ref<Record<string, string[]>>({})
const addAll = ref<string[]>([])
const bulkError = ref('')
watch([open, current], ([visible]) => {
  if (visible) {
    draft.value = Object.fromEntries(Object.entries(current.value).map(([name, labels]) => [name, [...labels]]))
    addAll.value = []
    bulkError.value = ''
  } else { draft.value = {}; addAll.value = [] }
}, { immediate: true })
const known = computed(() => data.value?.tag_vocabulary || tagVocabulary(data.value?.skills || []))
const vocabulary = computed(() => sessionTagVocabulary(known.value, draft.value, addAll.value))
const changes = computed(() => changedLabels(current.value, draft.value, vocabulary.value))
function applyToAll() {
  try {
    const next = Object.fromEntries(props.names.map(name => [name, validateLabels([...(draft.value[name] || []), ...addAll.value], vocabulary.value)]))
    draft.value = next
    addAll.value = []
    bulkError.value = ''
  } catch (cause) { bulkError.value = (cause as Error).message }
}
const action = useActionPlan(async () => { await refreshNuxtData(['registry']); emit('saved') })
// Close the editor once the result has been read, so the result dialog is not unmounted early.
watch(action.phase, (phase, previous) => { if (previous === 'finished' && phase === 'idle') open.value = false })
</script>
<template>
  <UModal v-model:open="open" :title="names.length === 1 ? `Edit tags of ${names[0]}` : `Edit tags of ${names.length} Skills`" description="Tags are your own grouping. They are saved in each Skill's skill.yaml and never change installations." :ui="{ content: 'sm:max-w-4xl' }">
    <template #body>
      <div v-if="names.length > 1" class="flex flex-wrap items-end gap-2 mb-4">
        <UFormField label="Add to all selected" class="grow"><TagInput v-model="addAll" :vocabulary="vocabulary" placeholder="Type a tag, press Enter" input-label="Tags to add to all selected Skills" /></UFormField>
        <UButton label="Add to all" color="neutral" variant="outline" :disabled="!addAll.length" @click="applyToAll" />
      </div>
      <p v-if="bulkError" role="alert" class="text-error text-sm mb-3">{{ bulkError }}</p>
      <p class="text-xs text-muted mb-3">Choose an existing tag or press Enter to create one. Suggestions show the most used tags first.</p>
      <div class="max-h-[60vh] overflow-auto border border-default rounded-md" role="region" aria-label="Tags per Skill" tabindex="0">
        <table class="sb-table table-fixed">
          <thead><tr><th class="w-1/3">Skill</th><th>Tags</th></tr></thead>
          <tbody>
            <tr v-for="name in names" :key="name">
              <td class="break-words font-medium">{{ name }}</td>
              <td><TagInput :model-value="draft[name] || []" :vocabulary="vocabulary" :input-label="`Tags of ${name}`" @update:model-value="draft[name] = $event" /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <template #footer>
      <UButton label="Cancel" color="neutral" variant="outline" @click="open = false" />
      <WorkspaceActionTooltip write v-slot="{ busy: operationBusy }"><UButton :label="changes ? `Review changes (${Object.keys(changes).length})` : 'No changes yet'" :disabled="operationBusy || !changes" @click="changes && action.preview({ kind: 'editLabels', labels: changes })" /></WorkspaceActionTooltip>
    </template>
  </UModal>
  <ActionPlanDialog :action="action" @back="action.cancel()" />
</template>
