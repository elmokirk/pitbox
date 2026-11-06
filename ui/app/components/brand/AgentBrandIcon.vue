<script setup lang="ts">
import { brandFor } from '../../utils/agentBrands'
import { computed } from 'vue'
const props = withDefaults(defineProps<{ harnessId: string; showLabel?: boolean; short?: boolean; size?: 'sm' | 'md' }>(), { showLabel: false, short: false, size: 'sm' })
const brand = computed(() => brandFor(props.harnessId))
</script>
<template>
  <span class="agent-brand" :title="brand.description || brand.iconLabel" :aria-label="brand.label" role="img">
    <UIcon :name="brand.icon" aria-hidden="true" :class="size === 'sm' ? 'brand-icon-sm' : 'brand-icon-md'" />
    <span v-if="showLabel" class="brand-label">{{ short ? brand.short || brand.label : brand.label }}</span>
  </span>
</template>
<style scoped>
.agent-brand { display: inline-flex; align-items: center; gap: 6px; }
.brand-icon-sm { font-size: 14px; }
.brand-icon-md { font-size: 18px; }
.brand-label { font-size: 12px; }
</style>
