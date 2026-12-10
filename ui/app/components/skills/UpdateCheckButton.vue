<script setup lang="ts">
import { ref } from 'vue'
import type { RegistrySkill } from '#shared/types/pitbox'
import { useUpdateCheck } from '../../composables/useUpdateCheck'
import UpdateCheckDialog from './UpdateCheckDialog.vue'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
const props = defineProps<{ skills: RegistrySkill[]; workspaceError?: unknown }>()
const emit = defineEmits<{ blocked: [] }>()
const open = ref(false)
const check = useUpdateCheck()
function start() {
  if (props.workspaceError) emit('blocked')
  else open.value = true
}
defineExpose({ start })
</script>
<template>
  <WorkspaceActionTooltip :blocked="!!workspaceError" write v-slot="{ busy: operationBusy }">
    <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Check for updates" :disabled="operationBusy || !!workspaceError" @click="start">
      Check for updates
      <UBadge v-if="check.names.value.length" color="warning" class="ml-2">{{ check.names.value.length }} updates</UBadge>
    </UButton>
  </WorkspaceActionTooltip>
  <UpdateCheckDialog v-if="open" v-model:open="open" :skills="skills" :workspace-error="workspaceError" />
</template>
