<script setup lang="ts">
// Content placeholder shaped like what will appear; action buttons keep their own `loading` state.
withDefaults(defineProps<{ label: string; shape?: 'table' | 'lines' | 'detail' | 'files'; rows?: number; columns?: number }>(), { shape: 'lines', rows: 3, columns: 4 })
const width = (index: number) => `${[92, 78, 64, 85, 70][index % 5]}%`
</script>
<template>
  <div role="status" aria-busy="true" class="loading-skeleton" :data-shape="shape">
    <span class="sr-only">{{ label }}</span>
    <div v-if="shape === 'table'" class="grid gap-3">
      <div v-for="row in rows" :key="row" class="grid gap-4" :style="{ gridTemplateColumns: `2fr repeat(${columns - 1}, 1fr)` }">
        <USkeleton v-for="column in columns" :key="column" class="h-5" />
      </div>
    </div>
    <div v-else-if="shape === 'detail'" class="grid gap-4">
      <USkeleton class="h-7 w-1/3" />
      <div class="flex gap-2"><USkeleton v-for="badge in 3" :key="badge" class="h-6 w-20" /></div>
      <USkeleton class="h-28 w-full" />
      <USkeleton v-for="box in rows" :key="box" class="h-10 w-full" />
    </div>
    <div v-else-if="shape === 'files'" class="grid gap-6" style="grid-template-columns: minmax(0, 1fr) minmax(0, 3fr)">
      <div class="grid gap-3 content-start"><USkeleton v-for="file in rows" :key="file" class="h-4" :style="{ width: width(file) }" /></div>
      <div class="grid gap-3 content-start"><USkeleton v-for="line in rows + 2" :key="line" class="h-4" :style="{ width: width(line) }" /></div>
    </div>
    <div v-else class="grid gap-3">
      <USkeleton v-for="line in rows" :key="line" class="h-4" :style="{ width: width(line) }" />
    </div>
  </div>
</template>
<style scoped>
.loading-skeleton { padding-block: 12px; }
</style>
