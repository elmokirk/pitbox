<script setup lang="ts" generic="T extends string | string[]">
import { computed } from 'vue'
import AgentTargetLabel from './AgentTargetLabel.vue'
import { agentBrands, brandFor, targetId } from '../../utils/agentBrands'
const props = defineProps<{ items: Array<{ value: string; label: string }>; placeholder?: string }>()
const model = defineModel<T>({ required: true })
const options = computed(() => props.items.map(item => {
  const target = known(item.value) ? item.value : known(item.label) ? item.label : undefined
  return { value: item.value, label: target ? brandFor(target).label : item.label, target }
}))
const selected = computed(() => (Array.isArray(model.value) ? model.value : [model.value]).map(value => options.value.find(item => item.value === value)).filter(item => !!item))
function known(value: string) { return Object.hasOwn(agentBrands, targetId(value)) }
</script>
<template>
  <USelect v-model="model" :items="options" :multiple="Array.isArray(model)" :placeholder="placeholder">
    <template #default><span class="inline-flex flex-wrap items-center gap-2"><template v-for="item in selected" :key="item.value"><AgentTargetLabel v-if="item.target" :target="item.target" /><span v-else>{{ item.label }}</span></template><span v-if="!selected.length">{{ placeholder }}</span></span></template>
    <template #item-label="{ item }"><AgentTargetLabel v-if="item.target" :target="item.target" /><span v-else>{{ item.label }}</span></template>
  </USelect>
</template>
