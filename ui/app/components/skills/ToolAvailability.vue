<script setup lang="ts">
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import { brandFor } from '../../utils/agentBrands'
defineProps<{ installed: string[] }>()
</script>
<template>
  <div class="tool-availability" role="group" :aria-label="installed.length ? `Installed in ${installed.join(', ')}` : 'Not installed'">
    <UTooltip v-for="tool in installed.slice(0, 3)" :key="tool" :text="`Installed in ${brandFor(tool).label}`"><AgentTargetLabel :target="tool" :compact="true" /></UTooltip>
    <UTooltip v-if="installed.length > 3" :text="installed.slice(3).join(', ')"><span class="tool-more">+{{ installed.length - 3 }}</span></UTooltip>
    <span v-if="!installed.length" class="tool-more">—</span>
  </div>
</template>
<style scoped>
.tool-availability { display: flex; align-items: center; gap: 5px; min-width: 68px; justify-content: flex-end; }
.tool-more { font-size: 11px; color: var(--sb-muted); }
</style>
