<script setup lang="ts">
import { computed, onUnmounted, watch } from 'vue'
import { useActionPlan } from '../../composables/useActionPlan'
import { useAdoptionSelection } from '../../composables/useAdoptionSelection'
import ActionPlanDialog from '../actions/ActionPlanDialog.vue'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import DiffViewer from '../diff/DiffViewer.vue'
import LoadingSkeleton from '../LoadingSkeleton.vue'
import type { AdoptionUnit, AdoptionSource } from '#shared/types/adoption'

const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ adopted: [] }>()
const action = useActionPlan(() => emit('adopted'))
const selection = useAdoptionSelection(action)
const busy = computed(() => action.phase.value === 'executing')
const comparisonCopies = computed(() => [
  { label: 'Base installed copy', path: selection.diff.value?.workspace.path },
  { label: 'Compared installed copy', path: selection.diff.value?.compared.path }
].map(side => ({ ...side, source: selection.catalog.value?.units.flatMap(unit => unit.sources.map((source, index) => ({ ...source, label: `${unit.name}, copy ${index + 1}` }))).find(source => source.path === side.path) })))
watch(open, value => { if (value) void selection.load(); else selection.cancel() }, { immediate: true })
onUnmounted(selection.cancel)
function compare(unit: AdoptionUnit, source: AdoptionSource) {
  const base = unit.sources.find(other => other.source_id && other.source_id !== source.source_id && !other.errors.length)
  if (source.source_id) void selection.compare(source.source_id, base?.source_id || undefined)
}
</script>
<template>
  <UModal v-model:open="open" title="Bring installed Skills" description="Choose whole Skills and bundles, review their sources, then confirm the strict preview." :dismissible="!busy" :close="busy ? { disabled: true } : true" :ui="{ content: 'sm:max-w-5xl' }">
    <template #body>
      <p>Installed files stay untouched. Each selected bundle includes all its members. Adoption stages private copies; activation is a separate action.</p>
      <LoadingSkeleton v-if="selection.loading.value" label="Reading installed sources" :rows="5" />
      <UAlert v-if="selection.error.value" color="error" title="Catalog unavailable" :description="selection.error.value" class="mt-3" />
      <template v-if="selection.catalog.value">
        <div class="mt-3">
          <UBadge :color="selection.catalog.value.complete ? 'info' : 'error'">{{ selection.catalog.value.complete ? 'Catalog ready' : 'Discovery incomplete — apply blocked' }}</UBadge>
          <UBadge color="warning" class="ml-2">Not scanned yet</UBadge>
          <p class="mt-2" aria-live="polite">{{ selection.catalog.value.units.length }} units · {{ selection.selected.value.length }} selected · {{ selection.catalog.value.units.length - selection.selected.value.length }} deferred.</p>
          <p>The strict content scan runs when you review your selection. Bulk selection is not a safety check.</p>
          <p>{{ selection.bulkAvailable.value.length }} more units available for bulk selection. {{ selection.individualReviewCount.value }} unselected {{ selection.individualReviewCount.value === 1 ? 'unit needs' : 'units need' }} individual review or exclusion.</p>
          <p>Selects up to {{ selection.selectionLimit.value }} units per batch for this installation, in catalog order, keeping your selections, manual exclusions and source choices. Use a smaller batch if needed, then reload the catalog for the next batch. Differing copies, invalid sources and all units sharing root or member names stay out of bulk selection. Clear selection resets checkbox exclusions.</p>
          <p v-for="(finding, index) in selection.catalog.value.discovery_errors" :key="index"><AgentTargetLabel v-if="finding.harness" :target="finding.harness" /> {{ finding.code }}: {{ finding.message }}</p>
        </div>
        <div class="sb-action-row">
          <UButton label="Select conflict-free units" color="neutral" variant="outline" :disabled="!selection.canSelectConflictFree.value" @click="selection.selectConflictFree()" />
          <UButton label="Clear selection" color="neutral" variant="ghost" :disabled="!selection.canClearSelection.value" @click="selection.clearSelection()" />
        </div>
        <div class="adoption-units">
          <article v-for="unit in selection.catalog.value.units" :key="unit.name" class="adoption-unit">
            <UCheckbox :label="unit.name" :model-value="selection.selected.value.includes(unit.name)" :disabled="busy || unit.sources.every(selection.invalidSource)" @update:model-value="selection.select(unit.name, $event === true)" />
            <UBadge v-if="unit.divergent" color="warning">Copies differ — choose one source</UBadge>
            <div v-for="(source, index) in unit.sources" :key="source.source_id || index" class="adoption-source">
              <div class="flex flex-wrap items-center gap-2">
                <label class="inline-flex items-center gap-2">
                  <input type="radio" :name="`source-${unit.name}`" :checked="selection.choices.value[unit.name] === source.source_id" :disabled="busy || selection.invalidSource(source)" :aria-label="`${unit.name}: choose copy ${index + 1}`" @change="selection.chooseSource(unit.name, source.source_id!)" />
                  Copy {{ index + 1 }}
                </label>
                <AgentTargetLabel v-for="harness in source.harnesses" :key="harness" :target="harness" />
                <UTooltip :text="source.path"><UButton icon="i-lucide-info" color="neutral" variant="ghost" size="xs" :aria-label="`${unit.name} copy ${index + 1} folder information`" /></UTooltip>
                <UBadge v-if="source.errors.length" color="error">Invalid source</UBadge>
                <UBadge v-if="source.conflicts.some(conflict => conflict.code === 'registry-collision')" color="error">Workspace name conflict</UBadge>
              </div>
              <p v-if="source.names.length > 1" class="text-sm mt-2">Whole bundle: {{ source.names.map(entry => `${entry.name} (${entry.role})`).join(', ') }}</p>
              <p v-for="finding in source.errors" :key="finding.code" class="text-sm">{{ finding.code }}: {{ finding.message }}</p>
              <div v-for="(conflict, conflictIndex) in source.conflicts" :key="conflictIndex" class="text-sm mt-2">
                <template v-if="conflict.code === 'registry-collision'">{{ conflict.name }} ({{ conflict.role }}) already exists. <NuxtLink :to="`/skills/${conflict.name}`">Open workspace Skill</NuxtLink>; leave this whole unit out.</template>
                <template v-else>{{ conflict.name }} ({{ conflict.role }}) is also in {{ conflict.units?.join(', ') }}. Select at most one conflicting unit.</template>
              </div>
              <div class="sb-action-row"><UButton label="Compare files" size="sm" color="neutral" variant="outline" :disabled="busy || !source.source_id || !!source.errors.length" @click="compare(unit, source)" /></div>
            </div>
          </article>
        </div>
        <p v-if="!selection.catalog.value.units.length" class="mt-3">No installed source units found.</p>
        <div v-if="selection.issues.value.length" role="alert" class="mt-3"><UBadge color="warning">Resolve selection</UBadge><p v-for="issue in selection.issues.value" :key="issue">{{ issue }}</p></div>
      </template>
      <LoadingSkeleton v-if="selection.comparing.value" label="Comparing selected copies" shape="files" :rows="4" />
      <UAlert v-if="selection.compareError.value" color="warning" title="Comparison unavailable" :description="selection.compareError.value" class="mt-3" />
      <section v-if="selection.diff.value" aria-label="Installed source comparison" class="mt-4">
        <p v-for="side in comparisonCopies" :key="side.label" class="flex flex-wrap items-center gap-2 mb-2">{{ side.label }}: {{ side.source?.label || 'No workspace copy' }} <AgentTargetLabel v-for="harness in side.source?.harnesses || []" :key="harness" :target="harness" /><UTooltip v-if="side.path" :text="side.path"><UButton icon="i-lucide-info" color="neutral" variant="ghost" size="xs" :aria-label="`${side.label} folder information`" /></UTooltip></p>
        <p>File modification times describe files on disk. They do not show installation time or authority.</p>
        <details><summary>File modification times</summary><p v-for="file in selection.diff.value.files" :key="file.path">{{ file.path }}: base last modified {{ file.mtime_workspace || 'unknown' }}; compared last modified {{ file.mtime_compared || 'unknown' }}</p></details>
        <DiffViewer :diff="selection.diff.value" old-label="Base installed copy" new-label="Compared installed copy" />
      </section>
      <ActionPlanDialog v-if="action.phase.value !== 'idle'" :action="action" :embedded="true" />
    </template>
    <template #footer>
      <div class="sb-action-row w-full">
        <UButton label="Cancel" color="neutral" variant="outline" :disabled="busy" @click="selection.cancel(); open = false" />
        <UButton label="Reload catalog" color="neutral" variant="outline" :disabled="busy || selection.loading.value" @click="selection.load()" />
        <UButton label="Review selected Skills" :disabled="!selection.canReview.value || action.phase.value === 'previewing'" @click="selection.review()" />
      </div>
    </template>
  </UModal>
</template>
<style scoped>
.adoption-units { display: grid; gap: 12px; margin-top: 16px; max-height: 50vh; overflow: auto; }
.adoption-unit { padding: 14px 0; border-bottom: 1px solid var(--sb-line); overflow-wrap: anywhere; }
.adoption-source { margin: 12px 0 0 16px; }
</style>
