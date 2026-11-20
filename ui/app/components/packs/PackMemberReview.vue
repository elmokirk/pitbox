<script setup lang="ts">
import StatusBadge from '../StatusBadge.vue'
import type { RegistryResponse } from '#shared/types/pitbox'
import LifecycleBadge from '../LifecycleBadge.vue'
// Reviewed Pack members with version, status and description, so similar names and stale versions stand out.
const props = defineProps<{ names: string[] }>()
const { data } = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
const rows = computed(() => props.names.map(name => ({ name, skill: data.value?.skills.find(skill => skill.name === name) })))
</script>
<template>
  <div class="max-h-80 overflow-auto border border-default rounded-md mt-2" role="region" :aria-label="`${names.length} Pack members`" tabindex="0">
    <table class="sb-table table-fixed">
      <thead><tr><th class="w-1/4">Skill</th><th class="w-20">Version</th><th class="w-40">Status</th><th>Description</th></tr></thead>
      <tbody>
        <tr v-for="row in rows" :key="row.name">
          <td class="break-words font-medium">{{ row.name }}</td>
          <td>{{ row.skill?.version || '-' }}</td>
          <td><LifecycleBadge v-if="row.skill" :lifecycle="row.skill.lifecycle" /><StatusBadge v-else color="info" icon="i-lucide-folder-input">Not in workspace</StatusBadge></td>
          <td class="text-muted">{{ row.skill?.description || '' }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
