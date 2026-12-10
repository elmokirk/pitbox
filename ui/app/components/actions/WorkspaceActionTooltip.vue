<script setup lang="ts">
import { computed, useId } from 'vue'
import { operationWriteReason, useOperations } from '../../composables/useOperations'

const props = defineProps<{ blocked?: boolean; write?: boolean; row?: boolean }>()
const { current } = useOperations()
const reasonId = useId()
const operation = computed(() => props.write ? current.value : null)
const reason = computed(() => operation.value ? operationWriteReason(operation.value) : props.blocked ? 'Repair the workspace first' : '')
</script>

<template>
  <UTooltip v-if="reason" :text="reason">
    <span class="inline-flex [&_button:disabled]:pointer-events-none" role="group" aria-label="Write action unavailable"
      :aria-describedby="reasonId" :tabindex="row && operation ? -1 : 0">
      <slot :busy="!!operation" />
      <span :id="reasonId" class="sr-only">{{ reason }}</span>
    </span>
  </UTooltip>
  <slot v-else :busy="false" />
</template>
