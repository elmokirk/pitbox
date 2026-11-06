<script setup lang="ts">
import { computed } from 'vue'
import AgentTargetLabel from './AgentTargetLabel.vue'
import { targetTextParts } from '../../utils/agentBrands'
const props = defineProps<{ text: string }>()
const parts = computed(() => targetTextParts(props.text))
</script>
<template>
  <span><template v-for="(part, index) in parts" :key="index"><AgentTargetLabel v-if="part.target" :target="part.target" /><template v-else>{{ part.text }}</template></template></span>
</template>
