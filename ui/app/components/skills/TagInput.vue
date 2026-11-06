<script setup lang="ts">
import type { TagUsage } from '#shared/types/pitbox'
import { validateLabels } from '../../utils/skillTags'
const props = defineProps<{ vocabulary: TagUsage[]; inputLabel: string; placeholder?: string }>()
const model = defineModel<string[]>({ required: true })
const search = ref('')
const error = ref('')
const items = computed(() => props.vocabulary.map(tag => tag.label))
function update(values: string[]) {
  try { model.value = validateLabels(values, props.vocabulary); error.value = ''; return true }
  catch (cause) { error.value = (cause as Error).message; return false }
}
function create(value: string) {
  if (update([...(model.value || []), value])) search.value = ''
}
</script>
<template>
  <div>
    <UInputMenu v-model:search-term="search" :model-value="model" :items="items" multiple create-item virtualize open-on-click open-on-focus :placeholder="placeholder || 'Add a tag'" class="w-full" :aria-label="inputLabel" :aria-invalid="!!error" @update:model-value="update" @create="create">
      <template #item-label="{ item }">{{ item }}<span v-if="vocabulary.find(tag => tag.label === item)?.count === 0" class="ml-1 text-xs text-muted">new</span></template>
    </UInputMenu>
    <p v-if="error" role="alert" class="text-error text-xs mt-1">{{ error }}</p>
  </div>
</template>
