<script setup lang="ts">
import AgentTargetLabel from './AgentTargetLabel.vue'
import { changeCount } from '../../utils/agentBrands'
defineProps<{ target: string; installs: number; removals: number }>()
</script>
<template>
  <p class="mt-2 flex flex-wrap items-center gap-2 text-sm">
    <AgentTargetLabel :target="target" />
    <span v-if="installs" class="text-success">{{ changeCount(installs, 'install') }}</span>
    <span v-if="removals" class="text-error">{{ changeCount(removals, 'removal') }}</span>
  </p>
</template>
