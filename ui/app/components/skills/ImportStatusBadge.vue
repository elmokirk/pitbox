<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ status: string }>()
const color = computed(() => /Blocked|High/.test(props.status) ? 'error' : /decision|Left out|unresolved/.test(props.status) ? 'warning' : /Ready|added|Added|resolved|Resolved|Decided/.test(props.status) ? 'success' : 'neutral')
</script>
<template><UBadge class="whitespace-nowrap" :title="status" :aria-label="status" :color="color" :icon="color === 'error' ? 'i-lucide-circle-x' : color === 'warning' ? 'i-lucide-circle-alert' : 'i-lucide-circle-check'">{{ status === 'Already in workspace' ? 'In workspace' : status }}</UBadge></template>
