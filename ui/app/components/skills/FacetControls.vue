<script setup lang="ts">
import type { SkillFacets } from '../../utils/skillFacets'
import type { TagUsage } from '#shared/types/pitbox'
import { toggleItem } from '../../utils/view/toggleItem'
import { brandIconItems } from '../../utils/agentBrands'
import AgentTargetSelect from '../brand/AgentTargetSelect.vue'
import { LIFECYCLE_LABELS } from '../../utils/view/lifecycle'
const props = defineProps<{ facets: SkillFacets; areas: string[]; tags: TagUsage[]; harnesses: string[]; inbox?: boolean }>()
const emit = defineEmits<{ change: [value: SkillFacets] }>()
function toggle(key: 'areas' | 'tags', value: string) {
  emit('change', { ...props.facets, [key]: toggleItem(props.facets[key], value) })
}
const lifecycleItems = Object.entries(LIFECYCLE_LABELS).map(([value, label]) => ({ label, value }))
function multiple(key: 'lifecycle' | 'installed', value: string[]) {
  emit('change', { ...props.facets, [key]: '', columns: { ...props.facets.columns, [key === 'lifecycle' ? 'lifecycle' : 'installations']: value } })
}
</script>
<template>
  <div class="grid gap-5">
    <fieldset><legend class="mb-2 text-sm font-medium">Areas</legend><div class="grid grid-cols-2 gap-2"><UCheckbox v-for="area in areas" :key="area" :label="area" :model-value="facets.areas.includes(area)" @update:model-value="toggle('areas', area)" /></div></fieldset>
    <UFormField v-if="tags.length" label="Tags"><UInputMenu class="w-full" multiple virtualize value-key="value" :items="tags.map(tag => ({ label: `${tag.label} (${tag.count})`, value: tag.label }))" :model-value="facets.tags" placeholder="Any tag" aria-label="Filter by tags" @update:model-value="emit('change', { ...facets, tags: $event })" /></UFormField>
    <UFormField v-if="!inbox" label="Status"><USelect class="w-full" :model-value="facets.columns?.lifecycle || (facets.lifecycle ? [facets.lifecycle] : [])" multiple placeholder="Any status" :items="lifecycleItems" @update:model-value="multiple('lifecycle', $event)" /></UFormField>
    <UFormField label="Installed in"><AgentTargetSelect class="w-full" :model-value="facets.columns?.installations || (facets.installed ? [facets.installed] : [])" placeholder="Any agent" :items="[{ label: 'None', value: 'None' }, ...brandIconItems(harnesses)]" @update:model-value="multiple('installed', $event)" /></UFormField>
    <p class="text-xs text-muted">Selected values within a group match any; groups are combined.</p>
  </div>
</template>
