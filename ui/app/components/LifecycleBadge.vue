<script setup lang="ts">
import { computed } from 'vue'
import { lifecycleColor, lifecycleHint, lifecycleLabel } from '../utils/view/lifecycle'
import type { BatchStatus } from '#shared/actionError'
const props = withDefaults(defineProps<{ lifecycle?: string | null; enabled?: boolean; outcome?: BatchStatus; notRun?: boolean }>(), { enabled: true })
const outcomes = {
  succeeded: { label: 'Done', color: 'success', icon: 'i-lucide-check' },
  skipped: { label: 'Skipped', color: 'warning', icon: 'i-lucide-circle-minus' },
  failed: { label: 'Needs attention', color: 'error', icon: 'i-lucide-circle-alert' }
} as const
const result = computed(() => props.outcome ? outcomes[props.outcome] : null)
const off = computed(() => props.lifecycle === 'active' && props.enabled === false)
const hint = computed(() => off.value ? 'Off. Choose Turn on before installing this Skill.' : lifecycleHint(props.lifecycle || ''))
</script>
<template>
  <UBadge v-if="result" data-testid="lifecycle-badge" :color="result.color" :icon="result.icon" variant="subtle" size="sm">{{ notRun ? 'Not run' : result.label }}</UBadge>
  <UTooltip v-else :text="hint">
    <UBadge data-testid="lifecycle-badge" :color="off ? 'warning' : lifecycleColor(lifecycle || '')" variant="subtle" size="sm" class="lifecycle" :title="hint">{{ lifecycleLabel(lifecycle || '', enabled) || 'Unknown' }}</UBadge>
  </UTooltip>
</template>
