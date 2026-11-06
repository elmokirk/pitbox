<script setup lang="ts">
import TriggerOverlap from './TriggerOverlap.vue'
// The overlap audit loads only once the disclosure is opened. Class and attrs fall through to <details>.
defineProps<{ summary: string; skill?: string; members?: string[]; pack?: boolean }>()
const open = ref(false)
</script>
<template>
  <details @toggle="open = ($event.currentTarget as HTMLDetailsElement).open">
    <summary>{{ summary }}</summary>
    <TriggerOverlap v-if="open" :skill="skill" :members="members" :pack="pack" />
  </details>
</template>
