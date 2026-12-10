<script setup lang="ts">
import { skillSource, sourceLayerLabel } from '../../utils/skillSource'
import { highLabel } from '../../utils/severity'
import type { ActionIntent, AuditSkill, RegistrySkill } from '#shared/types/pitbox'
import SkillColumnMenu from './SkillColumnMenu.vue'
import { FILTER_COLUMNS, type FilterColumn, type SkillSort } from '../../utils/skillColumnMenu'
import type { SkillFacets } from '../../utils/skillFacets'
import InstallStateLabel from '../brand/InstallStateLabel.vue'
import ActionMenu from './ActionMenu.vue'
import HighlightedText from './HighlightedText.vue'
import type { SkillActionContext } from '../../utils/actionCatalog'
import { skillMenuItems } from '../../utils/skillRowMenu'
import { installChips } from '../../utils/view/installChips'
import LifecycleBadge from '../LifecycleBadge.vue'
import StatusBadge from '../StatusBadge.vue'
import { bundleName } from '../../utils/sourceKey'
import { columnLabel } from '../../utils/view/tableColumns'
import { sourceDate } from '../../utils/view/sourceDate'
import { useTableColumns } from '../../composables/view/useTableColumns'
import type { AuditLoadState } from '../../composables/useAuditObservation'

const props = defineProps<{
  hideLibrary?: boolean
  facetRows?: RegistrySkill[]
  facets?: SkillFacets
  rows: RegistrySkill[]
  updateNames?: string[]
  selected: string[]
  selectionRows?: RegistrySkill[]
  /** Accessible name of the select-all checkbox when the table shows one group. */
  selectAllLabel?: string
  auditRows: AuditSkill[] | null
  auditState?: AuditLoadState
  harnesses: string[]
  phrase: string
  descriptionOnly: boolean
  workspaceBlocked?: boolean
  ctx: Omit<SkillActionContext, 'selected'>
  /** Bundle root name to its nested Skills, shown read-only under the root row. */
  bundles?: Map<string, string[]>
  /** Inbox review layout: its own columns, including Description and Findings. */
  review?: boolean
  /** Inbox finding counts are still being scanned; rows without a count show a neutral checking state. */
  findingsPending?: boolean
  /** The background check gave up; the user refreshes to ask again. */
  findingsStalled?: boolean
}>()
const emit = defineEmits<{ facets: [value: SkillFacets]; sort: [value: SkillSort]; group: [value: 'library' | 'lifecycle']; toggle: [skill: RegistrySkill]; toggleAll: [rows: RegistrySkill[]]; install: [skill: RegistrySkill]; action: [intent: ActionIntent]; read: [name: string] }>()

const selectionScope = computed(() => props.selectionRows || props.rows)
const checked = computed(() => {
  const count = selectionScope.value.filter(row => props.selected.includes(row.name)).length
  return count === 0 ? false : count === selectionScope.value.length ? true : 'indeterminate' as const
})
const { columns: configuredColumns } = useTableColumns(props.review)
const columns = computed(() => props.hideLibrary ? configuredColumns.value.filter(column => column !== 'library') : configuredColumns.value)
const auditByName = computed(() => new Map((props.auditRows || []).map(audit => [audit.name, audit])))

const MENU_OMITTED_LABELS = ['Install in agents', 'Turn off in all agents']

function menu(skill: RegistrySkill) {
  const groups = skillMenuItems(skill, { selected: props.selected.includes(skill.name) }, {
    toggle: () => emit('toggle', skill),
    install: () => emit('install', skill),
    action: intent => emit('action', intent)
  })
  return groups
    .map(group => group
      .filter(item => !MENU_OMITTED_LABELS.includes(item.label))
      .map(item => item.label === 'Read Skill' ? { ...item, to: undefined, onSelect: () => emit('read', skill.name) } : item))
    .filter(group => group.length)
}

function read(event: MouseEvent, name: string) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  emit('read', name)
}
</script>
<template>
  <div class="skill-table-scroll" tabindex="0">
    <table class="sb-table skill-table" :class="{ 'review-table': review }" aria-label="Skills list">
      <thead>
        <tr>
          <th class="th-check" scope="col"><UCheckbox :model-value="checked" :disabled="!selectionScope.length" :aria-label="selectAllLabel || `Select all ${selectionScope.length} filtered Skills`" @update:model-value="emit('toggleAll', selectionScope)" /></th>
          <th v-for="column in columns" :key="column" :class="`th-${column}`" scope="col">
            <SkillColumnMenu v-if="facets && FILTER_COLUMNS.includes(column as FilterColumn)" :column="column as FilterColumn" :rows="facetRows || rows" :facets="facets" @facets="emit('facets', $event)" @sort="emit('sort', $event)" @group="emit('group', $event)" />
            <template v-else>{{ columnLabel(column) }}</template>
          </th>
          <th scope="col"><span class="visually-hidden">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        <template v-for="skill in rows" :key="skill.name">
          <tr :class="{ selected: selected.includes(skill.name) }">
            <td class="cell-check">
              <UCheckbox :model-value="selected.includes(skill.name)" :aria-label="`Select ${skill.name}`" @update:model-value="emit('toggle', skill)" />
            </td>
            <td v-for="column in columns" :key="column" :class="`cell-${column}`">
              <div v-if="column === 'name'" class="skill-name-content">
                <UTooltip :text="skill.name">
                  <NuxtLink :to="`/skills/${encodeURIComponent(skill.name)}`" class="skill-name" @click.capture="read($event, skill.name)">{{ skill.name }}</NuxtLink>
                </UTooltip>
                <UBadge v-if="updateNames?.includes(skill.name)" color="warning">Update available</UBadge>
                <UBadge v-if="bundles?.has(skill.name)" color="info" variant="subtle">Bundle</UBadge>
                <LifecycleBadge v-if="(skill.lifecycle !== 'active' || skill.enabled === false) && !columns.includes('lifecycle')" :lifecycle="skill.lifecycle" :enabled="skill.enabled" />
                <StatusBadge v-if="skill.high_findings" :class="{ 'name-findings': columns.includes('findings') }" color="error" icon="i-lucide-shield-alert">{{ highLabel(skill.high_findings) }}</StatusBadge>
              </div>
              <span v-else-if="column === 'description'" class="cell-plain description-text" :title="skill.description">{{ skill.description || '-' }}</span>
              <StatusBadge v-else-if="column === 'findings' && skill.high_findings" color="error" icon="i-lucide-shield-alert">{{ highLabel(skill.high_findings) }}</StatusBadge>
              <span v-else-if="column === 'findings' && findingsPending && skill.high_findings === undefined" class="cell-plain" role="status">{{ findingsStalled ? 'Refresh to retry' : 'Checking…' }}</span>
              <span v-else-if="column === 'findings'" class="cell-plain" :title="skill.high_findings === 0 ? 'No High findings' : undefined">-</span>
              <div v-else-if="column === 'installations'" class="install-chips" role="group" :aria-label="`Installations of ${skill.name}`" :aria-busy="auditState === 'loading' || auditState === 'refreshing'">
                <InstallStateLabel v-for="chip in installChips(auditByName.get(skill.name), harnesses)" :key="chip.harness" :chip="chip" compact />
              </div>
              <LifecycleBadge v-else-if="column === 'lifecycle'" :lifecycle="skill.lifecycle" :enabled="skill.enabled" />
              <span v-else-if="column === 'labels'" class="cell-plain">{{ skill.labels?.length ? skill.labels.join(', ') : '-' }}</span>
              <UTooltip v-else-if="column === 'library' && bundleName(skill)" :text="bundleName(skill)">
                <span class="cell-plain provenance-text library-name" tabindex="0">{{ bundleName(skill) }}</span>
              </UTooltip>
              <span v-else-if="column === 'library'" class="cell-plain">-</span>
              <span v-else-if="column === 'author'" class="cell-plain provenance-text" :title="skill.declared_author">{{ skill.declared_author }}</span>
              <span v-else-if="column === 'source_owner' || column === 'prefix'" class="cell-plain provenance-text" :title="skill[column]">{{ skill[column] }}</span>
              <span v-else-if="column === 'source_date'" class="cell-plain whitespace-nowrap"><time :datetime="skill.changed_at || skill.ingested_at">{{ sourceDate(skill).date }}</time> <UBadge v-if="sourceDate(skill).imported" color="neutral" variant="subtle" size="sm">imported</UBadge></span>
              <span v-else-if="column === 'packs'" class="cell-plain">{{ skill.packs?.length ? skill.packs.join(', ') : '-' }}</span>
              <time v-else-if="column === 'added' || column === 'updated'" class="cell-plain" :datetime="skill[column] || undefined">{{ skill[column]?.slice(0, 10) || '-' }}</time>
              <span v-else-if="column === 'updated_by'" class="cell-plain" :title="skill.updated_by?.startsWith('mcp:') ? 'reported by the client' : undefined">{{ skill.updated_by || 'unknown (before v0.1)' }}<span v-if="skill.updated_by?.startsWith('mcp:')" class="text-xs text-muted"> (reported by the client)</span></span>
              <span v-else-if="column === 'source'" class="cell-plain"><a v-if="skillSource(skill).href" :href="skillSource(skill).href" target="_blank" rel="noopener noreferrer" class="underline">{{ skillSource(skill).label }}</a><template v-else>{{ skillSource(skill).label }}</template></span>
              <span v-else-if="column === 'layer'" class="cell-plain">{{ sourceLayerLabel(skill.layer) }}</span>
              <span v-else class="cell-plain version-text" :title="skill.version">{{ skill.version || '-' }}</span>
            </td>
            <td class="cell-actions">
              <ActionMenu :selected="[skill.name]" :skills="rows" :ctx="ctx" :extra-items="menu(skill)" :workspace-blocked="workspaceBlocked" compact />
            </td>
          </tr>
          <tr v-if="bundles?.get(skill.name)?.length" class="detail-row">
            <td :colspan="columns.length + 2" class="detail-cell">
              <details><summary>Bundle with {{ bundles.get(skill.name)!.length }} more {{ bundles.get(skill.name)!.length === 1 ? 'Skill' : 'Skills' }}, activates as a whole</summary>
                <ul class="bundle-members" :aria-label="`Skills in the Bundle ${skill.name}`"><li v-for="member in bundles.get(skill.name)" :key="member">{{ member }}</li></ul>
              </details>
            </td>
          </tr>
          <tr v-if="descriptionOnly" class="detail-row">
            <td :colspan="columns.length + 2" class="detail-cell">
              <HighlightedText v-if="skill.description" :text="skill.description" :phrase="phrase" />
              <p v-else>No description.</p>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
<style scoped>
.skill-table-scroll { overflow-x: auto; }
.skill-table { min-width: 640px; }
.skill-table th { font-size: 11px; white-space: nowrap; }
.skill-table th, .skill-table td { padding-inline: 6px; }
.skill-table th :deep(.column-options) { padding: 2px 0; gap: 4px; font: inherit; color: inherit; }
.th-check { width: 30px; }
.cell-check { width: 30px; }
.skill-table :deep(.skill-name) { color: var(--sb-ink); font-size: 13px; }
.skill-table :deep(.skill-name:hover) { color: var(--sb-signal); }
.skill-table tr.selected td { background: var(--sb-active); }
.cell-name { width: 100%; max-width: 0; min-width: 8rem; }
.skill-name-content { display: flex; align-items: center; gap: 8px; }
.skill-name-content :deep(.skill-name) { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.skill-name-content > :deep(:not(.skill-name)) { flex-shrink: 0; }
.cell-plain { color: var(--sb-muted); font-size: 12px; }
.provenance-text, .version-text { display: block; max-width: 6rem; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.version-text { max-width: 5rem; }
.description-text { display: -webkit-box; min-width: 12rem; max-width: 28rem; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.cell-prefix .provenance-text { max-width: 4rem; }
.cell-findings { white-space: nowrap; }
/* With a Findings column the High badge repeats under the name only on narrow screens, where that column scrolls out of view. */
.name-findings { display: none; }
@media (max-width: 640px) {
  .skill-name-content:has(.name-findings) { flex-wrap: wrap; row-gap: 2px; }
  .name-findings { display: inline-flex; flex-basis: 100%; width: max-content; max-width: max-content; }
}
/* On a phone the review keeps name, findings and version; Description and Status scroll out of reach anyway. */
@media (max-width: 480px) {
  .review-table :is(.th-description, .cell-description, .th-lifecycle, .cell-lifecycle) { display: none; }
}
.install-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; max-width: 15rem; }
.detail-row td { padding: 0 12px 10px 42px; font-size: 13px; color: var(--sb-muted); background: transparent; }
.bundle-members { margin: 6px 0 0; padding: 0; list-style: none; columns: 2 14rem; column-gap: 24px; }
.detail-row summary { cursor: pointer; }
.detail-cell { border-bottom: 1px solid var(--sb-line); }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
</style>
