<script setup lang="ts">
import type { RegistrySkill } from '#shared/types/pitbox'
import { filterPackMembers } from '../../utils/packSharing'
import LifecycleBadge from '../LifecycleBadge.vue'
const props = defineProps<{ skills: RegistrySkill[]; busy?: boolean }>()
const members = defineModel<string[]>({ required: true })
const search = ref('')
const selectedOnly = ref(false)
const visible = computed(() => filterPackMembers(props.skills, members.value, search.value, selectedOnly.value))
function toggle(name: string, selected: boolean) { members.value = selected ? [...new Set([...members.value, name])] : members.value.filter(member => member !== name) }
</script>
<template>
  <fieldset>
    <legend class="text-sm font-medium">Pack members</legend>
    <UInput v-model="search" type="search" icon="i-lucide-search" aria-label="Find pack members" placeholder="Filter by name or description" class="w-full my-2" />
    <div class="flex justify-between text-sm mb-2"><span>{{ members.length }} selected</span><UCheckbox v-model="selectedOnly" label="Selected only" /></div>
    <div class="max-h-72 overflow-auto border border-default rounded-md" role="region" aria-label="Pack members" tabindex="0">
      <table class="w-full text-sm table-fixed"><thead class="pack-head"><tr><th class="w-10 p-2"><span class="sr-only">Select</span></th><th class="text-left w-1/3 p-2">Name</th><th class="text-left w-40 p-2">Status</th><th class="text-left p-2">Description</th></tr></thead>
        <tbody><tr v-for="skill in visible" :key="skill.name"><td class="p-2"><UCheckbox :aria-label="skill.name" :model-value="members.includes(skill.name)" :disabled="busy" @update:model-value="toggle(skill.name, $event === true)" /></td><td class="p-2 break-words">{{ skill.name }}</td><td class="p-2"><LifecycleBadge :lifecycle="skill.lifecycle" /></td><td class="p-2 truncate" :title="skill.description">{{ skill.description }}</td></tr></tbody>
      </table>
      <p v-if="!visible.length" class="p-3 text-muted">No matching Skills.</p>
    </div>
  </fieldset>
</template>
<style scoped>
/* Column headings stand apart from the rows, as in the Skills table. */
.pack-head th { position: sticky; top: 0; z-index: 1; background: var(--sb-rail); color: var(--sb-muted); font-weight: 500; border-bottom: 1px solid var(--sb-line); }
</style>
