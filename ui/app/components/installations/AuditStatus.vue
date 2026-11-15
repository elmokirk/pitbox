<script setup lang="ts">
import type { AuditLoadState } from '../../composables/useAuditObservation'
defineProps<{ state: AuditLoadState; previous?: boolean }>()
const labels = {
  ready: '', loading: 'Checking installations…', refreshing: 'Refreshing',
  busy: 'Temporarily unavailable', error: 'Check failed', stale: 'Older snapshot', unknown: 'Unknown / unchecked'
}
</script>
<template>
  <UBadge v-if="state !== 'ready'" :color="state === 'error' ? 'error' : ['busy', 'stale'].includes(state) ? 'warning' : 'neutral'" variant="subtle" role="status" :title="previous ? 'Previous result — verification pending. Refresh to verify current installations.' : 'Unchecked installations are not classified as missing.'">
    {{ labels[state] }}<span v-if="previous"> · Previous result</span>
  </UBadge>
</template>
