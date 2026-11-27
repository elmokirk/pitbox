<script setup lang="ts">
import AgentTargetLabel from './AgentTargetLabel.vue'
import type { InstallChip } from '../../utils/view/installChips'
import { INSTALLATION_STATES } from '../../utils/installationHealth'
defineProps<{ chip: InstallChip; compact?: boolean }>()
</script>
<template>
  <UTooltip :text="chip.text">
    <span data-testid="install-state-label" class="install-state" role="img" :aria-label="chip.text" :data-state="chip.state" :data-shape="chip.state === 'unknown' ? 'outline' : INSTALLATION_STATES[chip.state].shape"><AgentTargetLabel :target="chip.harness" :compact="compact" /><span class="state-dot" aria-hidden="true">{{ chip.state === 'broken' || chip.state === 'invalid' ? '×' : '' }}</span></span>
  </UTooltip>
</template>
<style scoped>
.install-state { position: relative; display: inline-flex; align-items: center; }
.install-state[data-shape="outline"] { opacity: .5; }
.state-dot { position: absolute; top: -3px; right: -4px; width: 9px; height: 9px; border-radius: 50%; background: var(--sb-surface); box-shadow: 0 0 0 1.5px var(--sb-surface); }
[data-shape="outline"] .state-dot { display: none; }
[data-shape="filled"] .state-dot { background: var(--ui-success); }
[data-shape="ring"] .state-dot { border: 2px solid var(--ui-warning); }
[data-shape="cross"] .state-dot { color: var(--ui-error); font-size: 14px; font-weight: 700; line-height: 8px; text-align: center; }
[data-shape="square"] .state-dot { background: var(--ui-info); border-radius: 0; }
</style>
