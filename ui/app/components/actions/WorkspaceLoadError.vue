<script setup lang="ts">
import { computed } from 'vue'
import { workspaceErrorDetail } from '#shared/actionError'
import ActionErrorDetails from './ActionErrorDetails.vue'

const props = defineProps<{ cause: unknown; title: string; source?: string; pending?: boolean }>()
const emit = defineEmits<{ retry: [] }>()
const error = computed(() => ({ ...workspaceErrorDetail(props.cause), source: props.source || 'Workspace' }))
</script>

<template>
  <section role="alert" class="sb-notice my-4">
    <h2 class="font-semibold">{{ title }}</h2>
    <ActionErrorDetails :error="error" show-item />
    <div class="sb-action-row">
      <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Retry" :loading="pending" @click="emit('retry')" />
    </div>
  </section>
</template>
