<script setup lang="ts">
import type { AuditSkill, StorageGroup } from '#shared/types/pitbox'
import { installationState, installationDescription, rowAction, worstState } from '../../utils/installationHealth'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import { isLinkedTarget } from '../../utils/harnessStorage'
import LifecycleBadge from '../LifecycleBadge.vue'
import { brandFor } from '../../utils/agentBrands'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
const props = defineProps<{ rows: AuditSkill[]; harnesses: string[]; groups?: StorageGroup[]; workspaceBlocked?: boolean }>()
const emit = defineEmits<{ blocked: [] }>()
const { data: registry } = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
const offNames = computed(() => new Set(registry.value?.skills?.filter(skill => 'enabled' in skill && skill.enabled === false).map(skill => skill.name)))
const visibleTargets = computed(() => props.harnesses.filter(id => !props.rows.some(row => isLinkedTarget(row, id))))
const sort = ref('name')
const descending = ref(false)
const sorted = computed(() => [...props.rows].sort((a, b) => (sort.value === 'name' ? a.name.localeCompare(b.name) : installationState(a, sort.value).rank - installationState(b, sort.value).rank || a.name.localeCompare(b.name)) * (descending.value ? -1 : 1)))
function order(column: string) { descending.value = sort.value === column ? !descending.value : false; sort.value = column }
</script>
<template>
  <div class="matrix-scroll" role="region" aria-label="Agent installation matrix" tabindex="0">
    <table class="sb-table">
      <thead><tr>
        <th scope="col" :aria-sort="sort === 'name' ? descending ? 'descending' : 'ascending' : 'none'"><button type="button" @click="order('name')">Skill {{ sort === 'name' ? descending ? '\u2193' : '\u2191' : '' }}</button></th>
        <th v-for="target in visibleTargets" :key="target" scope="col" :aria-sort="sort === target ? descending ? 'descending' : 'ascending' : 'none'">
          <span class="inline-flex items-center gap-1 align-middle">
            <button type="button" class="matrix-sort" @click="order(target)"><AgentTargetLabel :target="target" short /> {{ sort === target ? descending ? '\u2193' : '\u2191' : '' }}</button>
            <UTooltip v-if="groups?.find(group => group.id === target)?.destination" :text="groups.find(group => group.id === target)!.destination"><UButton icon="i-lucide-info" color="neutral" variant="ghost" size="xs" class="text-muted" :ui="{ leadingIcon: 'size-3.5' }" :aria-label="brandFor(target).label + ' folder information'" /></UTooltip>
          </span>
        </th><th scope="col">Next step</th>
      </tr></thead>
      <tbody><tr v-for="row in sorted" :key="row.name">
        <th scope="row"><NuxtLink :to="`/skills/${row.name}`">{{ row.name }}</NuxtLink> <LifecycleBadge v-if="offNames.has(row.name)" :lifecycle="row.registry?.lifecycle" :enabled="false" /></th>
        <td v-for="target in visibleTargets" :key="target"><UTooltip :text="installationDescription(row, target)"><UBadge :color="installationState(row, target).color" :icon="installationState(row, target).icon" :aria-label="installationState(row, target).aria" :variant="installationState(row, target).color === 'neutral' ? 'outline' : 'subtle'">{{ installationState(row, target).label }}</UBadge></UTooltip></td>
        <td>
          <WorkspaceActionTooltip v-if="rowAction(row, visibleTargets) === 'Manage in agents'" :blocked="!!workspaceBlocked" row write v-slot="{ busy: operationBusy }">
            <UButton :to="operationBusy || workspaceBlocked ? undefined : `/skills/${row.name}?manage=1`" label="Manage in agents" :disabled="operationBusy || workspaceBlocked" color="neutral" variant="outline" size="sm" @click="workspaceBlocked && emit('blocked')" />
          </WorkspaceActionTooltip>
          <UButton v-else-if="rowAction(row, visibleTargets)" :to="`/audit/${row.name}`" :label="rowAction(row, visibleTargets)" color="neutral" variant="outline" size="sm" />
          <span v-else-if="worstState(row, visibleTargets).color === 'error'" class="text-muted">Review folder manually</span>
        </td>
      </tr></tbody>
    </table>
  </div>
</template>
<style scoped>
.matrix-scroll { max-height: min(70vh, 760px); overflow: auto; border: 1px solid var(--sb-line); overscroll-behavior: contain; }
.matrix-scroll:focus-visible { outline: 2px solid var(--sb-signal); }
.sb-table { min-width: 640px; }
.matrix-scroll thead th { position: sticky; top: 0; z-index: 2; background: var(--sb-surface); }
.matrix-scroll tbody th { position: static; text-align: left; }
th button { cursor: pointer; text-align: left; }
.matrix-sort { padding-block: 8px; }
th button:focus-visible { outline: 2px solid var(--sb-signal); }
td, th { vertical-align: middle; }
</style>
