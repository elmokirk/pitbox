<script setup lang="ts">
defineProps<{ modelValue: string; sources?: string[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>
<template>
  <div class="mt-4 flex flex-wrap items-center gap-2">
    <USelect :model-value="modelValue" :items="[{ label: 'All origins', value: '' }, ...[...new Set(['Repository', 'ZIP archive', 'Local copy', 'Local folder', ...(sources || []), ...(modelValue ? [modelValue] : [])])].map(value => ({ label: value, value }))]" aria-label="Origin" class="w-full" @update:model-value="emit('update:modelValue', String($event))" />
    <UButton v-if="modelValue" label="Clear source filter" color="neutral" variant="outline" @click="emit('update:modelValue', '')" />
  </div>
</template>
