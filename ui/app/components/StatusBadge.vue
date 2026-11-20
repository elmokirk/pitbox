<script setup lang="ts">
withDefaults(defineProps<{ color?: 'success' | 'warning' | 'error' | 'info' | 'neutral'; icon?: string }>(), { color: 'neutral', icon: 'i-lucide-info' })
</script>
<template><UBadge :color="color" :icon="icon"><slot /></UBadge></template>
