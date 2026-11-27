<script setup lang="ts">
import AgentTargetText from '../brand/AgentTargetText.vue'

defineProps<{ error: { source?: string; skill?: string; message: string; hint: string; code: string }; showItem?: boolean }>()
</script>

<template>
  <dl class="mt-2 space-y-1 text-sm break-words" data-testid="action-error-details">
    <div v-if="showItem"><dt class="sr-only">Item</dt><dd class="font-medium">{{ error.skill || error.source || 'Selected action' }}</dd></div>
    <div><dt class="sr-only">Reason</dt><dd><AgentTargetText :text="error.message" /></dd></div>
    <div><dt class="sr-only">Next step</dt><dd><AgentTargetText :text="error.hint" /></dd></div>
    <div><dt class="sr-only">Code</dt><dd><code>{{ error.code }}</code></dd></div>
  </dl>
</template>
