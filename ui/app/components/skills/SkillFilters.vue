<script setup lang="ts">
import type { SkillFacets } from '../../utils/skillFacets'
import type { TagUsage } from '#shared/types/pitbox'
import FacetControls from './FacetControls.vue'
const props = defineProps<{ facets: SkillFacets; areas: string[]; tags: TagUsage[]; harnesses: string[] }>()
const query = defineModel<string>('query', { required: true })
const emit = defineEmits<{ facets: [value: SkillFacets] }>()
const count = computed(() => props.facets.areas.length + props.facets.tags.length + Number(!!props.facets.lifecycle) + Number(!!props.facets.installed) + Object.values(props.facets.columns || {}).reduce((sum, values) => sum + (values?.length || 0), 0))
function reset() {
  emit('facets', { areas: [], tags: [], lifecycle: '', installed: '', columns: {} })
  query.value = ''
}
</script>
<template>
  <div class="sb-toolbar" role="search" aria-label="Search and filter skills">
    <UInput v-model="query" type="search" icon="i-lucide-search" placeholder="Search skills…" aria-label="Search skills" class="flex-1 min-w-40" />
    <UPopover :content="{ align: 'end' }">
      <UButton icon="i-lucide-list-filter" color="neutral" variant="outline">
        Filters <UBadge v-if="count" color="neutral" size="xs">{{ count }}</UBadge>
      </UButton>
      <template #content>
        <div class="p-5 w-80 max-h-[75vh] overflow-auto">
          <FacetControls :facets="facets" :areas="areas" :tags="tags" :harnesses="harnesses" @change="emit('facets', $event)" />
          <UButton v-if="count" class="mt-4" color="neutral" variant="link" label="Clear filters" @click="reset" />
        </div>
      </template>
    </UPopover>
    <UButton v-if="query || count" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Clear search and filters" @click="reset" />
  </div>
</template>
