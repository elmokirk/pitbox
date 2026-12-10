<script setup lang="ts">
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import type { AuditResponse } from '#shared/types/pitbox'
import { storageOptions } from '../../utils/harnessStorage'
import { toggleItem } from '../../utils/view/toggleItem'
const props = defineProps<{ names: string[]; targets: string[] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ plan: [targets: string[]] }>()
const { data: audit } = useLazyFetch<AuditResponse>('/api/harness-audit', { key: 'harness-audit' })
const options = computed(() => storageOptions(props.targets, audit.value?.storage_groups))
const selected = ref<string[]>([])
watch(open, isOpen => { if (isOpen) selected.value = [] })
function preview() { open.value = false; emit('plan', [...selected.value]) }
</script>
<template>
  <UModal v-model:open="open" title="Install in your tools" :description="`Choose destinations for ${names.length} selected Skill(s). Nothing changes until you review and confirm the plan.`">
    <template #body>
      <div class="grid gap-3">
        <div v-for="target in options" :key="target.value" class="target-row">
          <UCheckbox :aria-label="target.label" :model-value="selected.includes(target.value)" @update:model-value="selected = toggleItem(selected, target.value)">
            <template #label><AgentTargetLabel :target="target.value" /></template>
          </UCheckbox>
        </div>
        <p v-if="!targets.length" role="alert" class="text-muted">No tool destinations available. Refresh the installation audit.</p>
      </div>
      <details class="text-sm text-muted">
        <summary>Selected Skills</summary>
        <p class="mt-2 break-words">{{ names.join(', ') }}</p>
      </details>
    </template>
    <template #footer>
      <UButton color="neutral" variant="outline" label="Cancel" @click="open = false" />
      <WorkspaceActionTooltip write v-slot="{ busy }"><UButton label="Review installation" :disabled="busy || !selected.length" @click="preview" /></WorkspaceActionTooltip>
    </template>
  </UModal>
</template>
