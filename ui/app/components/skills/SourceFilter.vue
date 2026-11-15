<script setup lang="ts">
defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>
<template>
  <div class="flex flex-wrap items-end gap-3 my-4">
    <UFormField label="Repository or source" description="Filter loaded Skills by recorded repository or source type. Enable Columns → Source to see each origin." class="grow">
      <UInput :model-value="modelValue" aria-label="Repository or source" placeholder="example/your-repo, ZIP archive, local copy…" type="search" :maxlength="2048" class="w-full" @update:model-value="emit('update:modelValue', String($event))" />
    </UFormField>
    <UButton v-if="modelValue" label="Clear source filter" color="neutral" variant="outline" @click="emit('update:modelValue', '')" />
  </div>
</template>
