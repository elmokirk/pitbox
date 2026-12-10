<script setup lang="ts">
import type { AuditLoadState } from '../../composables/useAuditObservation'
defineProps<{ state: AuditLoadState; previous?: boolean; hasTargets: boolean }>()
const labels = {
  ready: 'No agent folders detected', loading: 'Checking installations…', refreshing: 'Refreshing',
  busy: 'Temporarily unavailable', error: 'Check failed', stale: 'Older snapshot', unknown: 'Unknown / unchecked'
}
</script>
<template>
  <div v-if="state !== 'ready' || !hasTargets" class="sb-notice mb-3" role="status">
    <UBadge :color="state === 'error' ? 'error' : ['busy', 'stale'].includes(state) ? 'warning' : 'neutral'" variant="subtle" :title="state === 'ready' ? undefined : previous ? 'Previous result — verification pending. Refresh to verify current installations.' : 'Unchecked installations are not classified as missing.'">
      {{ labels[state] }}<span v-if="previous && state !== 'ready'"> · Previous result</span>
    </UBadge>
    <p v-if="state === 'stale' || state === 'ready'">Refresh to check your agent folders.</p>
  </div>
</template>
