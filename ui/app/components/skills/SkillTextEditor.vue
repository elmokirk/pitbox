<script setup lang="ts">
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import { computed, ref, watch } from 'vue'
import SkillMarkdown from './SkillMarkdown.vue'
import ActionPlanDialog from '../actions/ActionPlanDialog.vue'
import { useActionPlan } from '../../composables/useActionPlan'
import { confirmDiscard } from '../../utils/skillEdit'

const props = defineProps<{ name: string; file?: string; content: string; descriptionOnly?: boolean }>()
const emit = defineEmits<{ dirty: [value: boolean]; saved: []; close: []; busy: [value: boolean] }>()
const draft = ref(props.content)
const original = ref(props.content)
const preview = ref(false)
const dirty = computed(() => draft.value !== original.value)
const tooLarge = computed(() => new TextEncoder().encode(draft.value).length > 256 * 1024)
watch(dirty, value => emit('dirty', value), { immediate: true })
const action = useActionPlan(() => {
  if (action.receipt.value?.errors.length) return
  const reviewed = action.context.value?.intent
  if (reviewed?.kind === 'edit') original.value = reviewed.content
  else if (reviewed?.kind === 'editDescription') original.value = reviewed.description
  emit('dirty', dirty.value)
  emit('saved')
})
watch(action.phase, phase => emit('busy', phase === 'executing'))
function review() {
  if (!dirty.value || tooLarge.value) return
  void action.preview(props.descriptionOnly
    ? { kind: 'editDescription', name: props.name, description: draft.value }
    : { kind: 'edit', name: props.name, file: props.file || 'SKILL.md', content: draft.value })
}
function close() {
  if (confirmDiscard(dirty.value)) { emit('dirty', false); emit('close') }
}
</script>
<template>
  <section class="space-y-3" aria-label="Skill text editor">
    <template v-if="action.phase.value === 'idle'">
    <div class="flex flex-wrap gap-2">
      <UButton color="neutral" variant="outline" :label="preview ? 'Text' : 'Preview'" @click="preview = !preview" />
      <WorkspaceActionTooltip write v-slot="{ busy: operationBusy }"><UButton label="Review save" :disabled="operationBusy || !dirty || tooLarge || (descriptionOnly && !draft.trim())" @click="review" /></WorkspaceActionTooltip>
      <UButton color="neutral" variant="ghost" label="Close editor" @click="close" />
    </div>
    <SkillMarkdown v-if="preview" :source="draft" />
    <UTextarea v-else v-model="draft" autoresize :rows="8" :maxrows="30" class="w-full" :ui="{ base: 'font-mono' }" :aria-label="descriptionOnly ? 'Description' : `Edit ${file}`" />
    <p v-if="tooLarge" role="alert" class="text-error">Text exceeds the 256 KiB edit limit.</p>
    <p class="text-xs text-muted">Review the diff, scan and patch version before confirming. Skill status stays unchanged.</p>
    </template>
    <ActionPlanDialog :action="action" embedded @busy="emit('busy', $event)" @back="action.cancel()" />
  </section>
</template>
