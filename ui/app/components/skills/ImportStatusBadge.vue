<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ status: string }>()
const appearance = computed(() => {
  if (/\b(?:Blocked|High)\b/.test(props.status)) return { color: 'error', icon: 'i-lucide-circle-x' } as const
  if (/\b(?:Medium|decision|Left out|unresolved)\b/.test(props.status)) return { color: 'warning', icon: 'i-lucide-circle-alert' } as const
  if (/\bLow\b/.test(props.status)) return { color: 'neutral', icon: 'i-lucide-info' } as const
  if (/\b(?:Ready|Added|Resolved|Decided|Chosen)\b/.test(props.status)) return { color: 'success', icon: 'i-lucide-circle-check' } as const
  return { color: 'neutral', icon: 'i-lucide-circle' } as const
})
</script>
<template>
  <UBadge class="whitespace-nowrap" :title="status" :aria-label="status" :color="appearance.color" :icon="appearance.icon">
    {{ status === 'Already in workspace' ? 'In workspace' : status }}
  </UBadge>
</template>
