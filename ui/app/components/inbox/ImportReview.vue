<script setup lang="ts">
import { computed } from 'vue'
import type { ActionIntent } from '#shared/types/pitbox'
import type { ImportConflicts } from '#shared/importConflicts'
import { isSkillName } from '#shared/constants'
import { importSelection } from '../../utils/importSelection'
import ImportOptions from './ImportOptions.vue'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import { useOperations } from '../../composables/useOperations'

type ImportIntent = Extract<ActionIntent, { kind: 'ingest' }>
const props = defineProps<{ intent: ImportIntent; conflicts?: ImportConflicts | null; busy: boolean; reviewable: boolean }>()
const { current } = useOperations()
const emit = defineEmits<{ change: [intent: ImportIntent]; preview: [intent: ImportIntent] }>()
const valid = computed(() => (!props.intent.skill || isSkillName(props.intent.skill)) && (!props.intent.rename || isSkillName(props.intent.rename)))
function change(field: 'skill' | 'rename', value: string) {
  const next = { ...props.intent }
  delete next[field]
  if (value) next[field] = value
  emit('change', next)
}
function preview() {
  if (valid.value && !props.busy && !current.value) emit('preview', { kind: 'ingest', ...importSelection(props.intent.source, props.intent.skill || '', props.intent.rename || '') })
}
</script>
<template>
  <section class="grid gap-4 my-4" aria-label="Import selection">
    <p class="text-sm text-muted">{{ intent.skill || 'Source selection' }} → {{ intent.rename || 'Original name' }}. The Source is recorded. A target name applies to exactly one unit; members keep their names.</p>
    <div v-if="conflicts?.name_count" class="sb-notice">
      <p>{{ conflicts.unit_count }} source unit(s) have {{ conflicts.name_count }} workspace name conflict(s).</p>
      <ul><li v-for="(item, index) in conflicts.items" :key="index"><NuxtLink :to="`/skills/${encodeURIComponent(item.existing_name)}`" class="underline">{{ item.existing_name }}</NuxtLink> · {{ item.role === 'member' ? 'Member' : 'Root' }}<span v-if="item.unit_name"> in {{ item.unit_name }}</span></li></ul>
      <p v-if="conflicts.omitted">{{ conflicts.omitted }} additional conflict(s) are not listed.</p>
      <p v-if="conflicts.items.some(item => item.role === 'member')">Renaming the root does not rename members. Choose another unit or selection and review again.</p>
      <p v-else>Open the existing workspace entry, or choose another name or selection and review again.</p>
    </div>
    <form class="grid gap-4" @submit.prevent="preview">
      <ImportOptions :skill="intent.skill || ''" :rename="intent.rename || ''" :disabled="busy" @update:skill="change('skill', $event)" @update:rename="change('rename', $event)" />
      <p v-if="!valid" class="text-sm text-error">Use lowercase letters and digits separated by single hyphens, up to 128 characters.</p>
      <div v-if="reviewable" class="sb-action-row"><WorkspaceActionTooltip write v-slot="{ busy: operationBusy }"><UButton label="Review import" type="submit" :disabled="operationBusy || busy || !valid" /></WorkspaceActionTooltip></div>
    </form>
  </section>
</template>
