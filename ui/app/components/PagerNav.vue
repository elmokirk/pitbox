<script setup lang="ts">
defineProps<{ pages: number; label: string }>()
const page = defineModel<number>({ required: true })
</script>
<template>
  <nav v-if="pages > 1" class="pager" :aria-label="label">
    <UButton
      icon="i-lucide-chevron-left"
      color="neutral"
      variant="ghost"
      aria-label="Previous page"
      :disabled="page <= 1"
      @click="page--"
    />
    <span>{{ page }} / {{ pages }}</span>
    <UButton
      icon="i-lucide-chevron-right"
      color="neutral"
      variant="ghost"
      aria-label="Next page"
      :disabled="page >= pages"
      @click="page++"
    />
  </nav>
</template>
<style scoped>
.pager { display: flex; align-items: center; justify-content: center; gap: 12px; margin-top: 20px; color: var(--sb-muted); font-size: 12px; }
</style>
