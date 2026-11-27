<script setup lang="ts">
const appConfig = useAppConfig()
import type { RegistrySkill } from '#shared/types/pitbox'
import { columnValues, type FilterColumn, type SkillSort } from '../../utils/skillColumnMenu'
import type { SkillFacets } from '../../utils/skillFacets'
import { columnLabel } from '../../utils/view/tableColumns'
import { lifecycleLabel } from '../../utils/view/lifecycle'
import { brandFor } from '../../utils/agentBrands'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import { toggleItem } from '../../utils/view/toggleItem'
const props = defineProps<{ column: FilterColumn; rows: RegistrySkill[]; facets: SkillFacets }>()
const emit = defineEmits<{ facets: [value: SkillFacets]; sort: [value: SkillSort]; group: [value: 'library' | 'lifecycle'] }>()
const values = computed(() => columnValues(props.rows, props.column))
const selected = computed(() => props.facets.columns?.[props.column] || (props.column === 'lifecycle' && props.facets.lifecycle ? [props.facets.lifecycle] : props.column === 'installations' && props.facets.installed ? [props.facets.installed] : []))
function toggle(value: string) {
  emit('facets', { ...props.facets, ...(props.column === 'lifecycle' ? { lifecycle: '' } : props.column === 'installations' ? { installed: '' } : {}), columns: { ...props.facets.columns, [props.column]: toggleItem(selected.value, value) } })
}
function label(value: string) { return props.column === 'lifecycle' ? lifecycleLabel(value) : props.column === 'installations' && value !== 'None' ? brandFor(value).label : value }
</script>
<template>
  <UPopover>
    <UButton color="neutral" variant="ghost" size="xs" class="column-options" :label="columnLabel(column)" :trailing-icon="appConfig.ui.icons.chevronDown" :aria-label="`${columnLabel(column)} column options`" />
    <template #content>
      <div class="p-3 w-72 max-h-80 overflow-auto grid gap-2" :aria-label="`${columnLabel(column)} options`">
        <UButton color="neutral" variant="ghost" label="Sort ascending" icon="i-lucide-arrow-up" @click="emit('sort', { column, direction: 'asc' })" />
        <UButton color="neutral" variant="ghost" label="Sort descending" icon="i-lucide-arrow-down" @click="emit('sort', { column, direction: 'desc' })" />
        <UButton v-if="column === 'lifecycle' || column === 'library'" color="neutral" variant="ghost" label="Group by this column" icon="i-lucide-list-tree" @click="emit('group', column)" />
        <fieldset v-if="column !== 'updated'" class="grid gap-2"><legend class="text-sm mb-2">Filter by value</legend>
          <UCheckbox v-for="value in values" :key="value" :label="label(value)" :aria-label="label(value)" :model-value="selected.includes(value)" @update:model-value="toggle(value)">
            <template #label><AgentTargetLabel v-if="column === 'installations' && value !== 'None'" :target="value" /><span v-else>{{ label(value) }}</span></template>
          </UCheckbox>
        </fieldset>
        <p v-if="column !== 'updated'" class="text-xs text-muted">No checked values means all values.</p>
      </div>
    </template>
  </UPopover>
</template>
