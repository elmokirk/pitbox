<script setup lang="ts">
import type { WorkspaceOperation } from '#shared/types/pitbox'
import AgentTargetText from '../brand/AgentTargetText.vue'
import { operationTimeRemaining } from '../../composables/useOperations'

defineProps<{ operation: WorkspaceOperation }>()

</script>

<template>
  <p role="status" class="text-sm">
    <AgentTargetText :text="operation.label" /> · {{ operation.done }}/{{ operation.total }}
    <template v-if="operation.status === 'running'">
      · <span>{{ operationTimeRemaining(operation.eta_seconds) }}</span>
    </template>
  </p>
</template>
