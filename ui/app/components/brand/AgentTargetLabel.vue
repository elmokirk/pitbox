<script setup lang="ts">
import { computed } from 'vue'
import AgentBrandIcon from './AgentBrandIcon.vue'
import { brandFor, targetId } from '../../utils/agentBrands'
const props = defineProps<{ target: string; path?: string; compact?: boolean; short?: boolean }>()
const id = computed(() => targetId(props.target))
const information = computed(() => props.path || props.target.match(/~\/[^)]+/)?.[0]?.trim())
</script>
<template>
  <span class="inline-flex items-center gap-2 align-middle" data-target-label>
    <AgentBrandIcon :harness-id="id" :show-label="!compact" :short="short" />
    <UTooltip v-if="information" :text="[brandFor(id).description, information].filter(Boolean).join('. ')">
      <UButton icon="i-lucide-info" color="neutral" variant="ghost" size="xs" :aria-label="brandFor(id).label + ' folder information'" />
    </UTooltip>
  </span>
</template>
