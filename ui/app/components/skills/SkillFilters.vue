<script setup lang="ts">
import { useTemplateRef } from 'vue'
import type { SkillFacets } from '../../utils/skillFacets'
import type { TagUsage } from '#shared/types/pitbox'
import SourceFilter from './SourceFilter.vue'
import FacetControls from './FacetControls.vue'
const props = defineProps<{ facets: SkillFacets; areas: string[]; tags: TagUsage[]; harnesses: string[]; sources?: string[]; inbox?: boolean }>()
const query = defineModel<string>('query', { required: true })
const searchInput = useTemplateRef('searchInput')
defineExpose({ focusSearch: () => searchInput.value?.inputRef?.focus() })
const sourceQuery = defineModel<string>('sourceQuery', { default: '' })
const emit = defineEmits<{ facets: [value: SkillFacets] }>()
const count = computed(() => Number(!!sourceQuery.value) + props.facets.areas.length + props.facets.tags.length + Number(!!props.facets.lifecycle) + Number(!!props.facets.installed) + Object.values(props.facets.columns || {}).reduce((sum, values) => sum + (values?.length || 0), 0))
function reset() {
  emit('facets', { areas: [], tags: [], lifecycle: '', installed: '', columns: {} })
  query.value = ''
  sourceQuery.value = ''
}
</script>
<template>
  <div class="sb-toolbar" role="search" aria-label="Search and filter skills">
    <UInput ref="searchInput" v-model="query" type="search" icon="i-lucide-search" placeholder="Search skills…" aria-label="Search skills" class="flex-1 min-w-40" />
    <UPopover :content="{ align: 'end' }">
      <UButton icon="i-lucide-list-filter" color="neutral" variant="outline">
        Filters <UBadge v-if="count" color="neutral" size="xs">{{ count }}</UBadge>
      </UButton>
      <template #content>
        <div class="p-5 w-80 max-h-[75vh] overflow-auto">
          <FacetControls :facets="facets" :areas="areas" :tags="tags" :harnesses="harnesses" :inbox="inbox" @change="emit('facets', $event)" />
          <SourceFilter v-model="sourceQuery" :sources="sources" />
          <UButton v-if="count" class="mt-4" color="neutral" variant="link" label="Clear filters" @click="reset" />
        </div>
      </template>
    </UPopover>
    <UButton v-if="query || count" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Clear search and filters" @click="reset" />
  </div>
</template>
