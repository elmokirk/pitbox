<script setup lang="ts">
import { lifecycleColor, lifecycleHint, lifecycleLabel } from '../utils/view/lifecycle'
// The one coloured status badge for Skill lifecycle; every table and review step uses it.
defineProps<{ lifecycle?: string | null }>()
</script>
<template>
  <UTooltip :text="lifecycleHint(lifecycle || '')">
    <UBadge :color="lifecycleColor(lifecycle || '')" variant="subtle" size="sm" class="lifecycle" :title="lifecycleHint(lifecycle || '')">{{ lifecycleLabel(lifecycle || '') || 'Unknown' }}</UBadge>
  </UTooltip>
</template>
