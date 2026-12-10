<script setup lang="ts">
import { PAGE_SIZE } from '#shared/constants'
import { nextTick, useTemplateRef } from 'vue'
import WorkspaceLoadError from '../components/actions/WorkspaceLoadError.vue'
import WorkspaceActionTooltip from '../components/actions/WorkspaceActionTooltip.vue'
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import SkillLoadFailures from '../components/skills/SkillLoadFailures.vue'
import UpdateCheckButton from '../components/skills/UpdateCheckButton.vue'
import { useUpdateCheck } from '../composables/useUpdateCheck'
import { skillSections } from '../utils/skillColumnMenu'
import { INSTALL_MODE_ITEMS } from '../utils/skillTableFilters'
import SkillFilters from '../components/skills/SkillFilters.vue'
import SkillTable from '../components/skills/SkillTable.vue'
import ColumnsMenu from '../components/skills/ColumnsMenu.vue'
import SkillReaderDialog from '../components/skills/SkillReaderDialog.vue'
import DuplicateAudit from '../components/skills/DuplicateAudit.vue'
import SelectionBar from '../components/skills/SelectionBar.vue'
import ManageAgentsDialog from '../components/skills/ManageAgentsDialog.vue'
import FirstRunPanel from '../components/skills/FirstRunPanel.vue'
import ActionPlanDialog from '../components/actions/ActionPlanDialog.vue'
import PackWizard from '../components/packs/PackWizard.vue'
import TagEditorDialog from '../components/skills/TagEditorDialog.vue'
import PagerNav from '../components/PagerNav.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useSkillCatalog } from '../composables/useSkillCatalog'
import { useSkillSelection } from '../composables/useSkillSelection'
import { useInboxSelection } from '../composables/useInboxSelection'
import { sourceGroups, type SourceGroup } from '../utils/sourceKey'
import { CATALOG_PAGE_SIZE, pageCount } from '../utils/view/paging'
import AuditStatus from '../components/installations/AuditStatus.vue'
import AgentTargetLabel from '../components/brand/AgentTargetLabel.vue'
import { snapshotAge, snapshotMessage, installedAgentIds } from '../utils/snapshotSummary'
import { skillSource } from '../utils/skillSource'
import { highLabel } from '../utils/severity'
import type { RegistrySkill } from '#shared/types/pitbox'

import { recoveryOperationItems, useOperations } from '../composables/useOperations'

const { recovery } = useOperations()
const updateCheck = useTemplateRef('updateCheck')
const catalog = useSkillCatalog()
const sources = computed(() => [...new Set(catalog.filterRows.value.map(row => skillSource(row).repository).filter((value): value is string => !!value))].sort())
const installedAgents = computed(() => installedAgentIds(catalog.rows.value))
const externalChanges = computed(() => snapshotMessage(catalog.auditState.value, catalog.auditRows.value || []))
const updated = computed(() => snapshotAge(catalog.data.value?.generated))
const updates = useUpdateCheck()
const skillsSelection = useSkillSelection()
const inboxSelection = useInboxSelection(catalog.inboxRows)
const reviewBusy = ref(false)
const action = useActionPlan(async () => { await refreshNuxtData(['registry', 'harness-audit']) }, () => catalog.error.value)
const workspaceBlocked = computed(() => !!catalog.error.value)
function openImport() { if (!action.blockIfWorkspaceUnavailable()) return navigateTo('/skills/import') }

const auditOpen = ref(false)
const inventoryMenu = computed(() => [
  { label: 'Bring installed Skills', icon: 'i-lucide-download', onSelect: () => { void openImport() } },
  { label: 'Refresh Skills list', icon: 'i-lucide-refresh-cw', onSelect: () => catalog.refresh() },
  { label: 'Find duplicate Skills', icon: 'i-lucide-copy', onSelect: () => { auditOpen.value = true } }
].map(item => ({ ...item, disabled: workspaceBlocked.value, onSelect: () => { if (!action.blockIfWorkspaceUnavailable()) item.onSelect() } })))


const readerOpen = ref(false)
const readerName = ref('')
function read(name: string) { readerName.value = name; readerOpen.value = true }

const installOpen = ref(false)
const installNames = ref<string[]>([])
function openInstall(names: string[]) { if (!action.blockIfWorkspaceUnavailable()) { installNames.value = [...names]; installOpen.value = true } }
// Activation always names the selected Skills, so High findings stay in the one reviewed plan.
function activateSelected(names: string[]) {
  if (action.blockIfWorkspaceUnavailable()) return
  const selected = new Set(names)
  const inbox = catalog.rows.value.filter(row => selected.has(row.name) && row.lifecycle === 'inbox')
  if (!inbox.length) return
  if (groupedInbox.value) rememberReviewedGroups(groups.value.filter(group => group.rows.some(row => selected.has(row.name))).map(group => group.id))
  void action.preview({ kind: 'activateBatch', names: inbox.map(row => row.name) })
}


const groupBy = catalog.group
const groupedInbox = catalog.review
const expanded = ref(new Set<string>())
function toggleGroup(name: string) {
  if (expanded.value.has(name)) expanded.value.delete(name)
  else expanded.value.add(name)
}
let reviewedGroups: { names: string[]; order: string[] } | undefined
function rememberReviewedGroups(names: string[]) {
  reviewedGroups = { names, order: groups.value.map(group => group.id) }
}
// Inbox review: one group per Source, collapsed, with search and paging inside the group.
const groups = computed(() => groupedInbox.value ? sourceGroups(catalog.rows.value, catalog.selectionRows.value) : [])
const groupSearch = ref<Record<string, string>>({})
const groupPage = ref<Record<string, number>>({})
const searchedIn = (group: SourceGroup) => !!groupSearch.value[group.id]?.trim()
function matching(group: SourceGroup) {
  const text = groupSearch.value[group.id]?.trim().toLowerCase()
  return text ? group.rows.filter(row => [row.name, row.description || '', ...(group.bundles.get(row.name) || [])].some(value => value.toLowerCase().includes(text))) : group.rows
}
const groupPages = (group: SourceGroup) => pageCount(matching(group).length, PAGE_SIZE)
function visibleRows(group: SourceGroup) {
  const page = Math.min(groupPage.value[group.id] || 1, Math.max(1, groupPages(group)))
  return matching(group).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
}
/** High findings in the group, spelled like the row badge; the review names them before activation does. */
const risky = (group: SourceGroup) => group.rows.reduce((sum, row) => sum + (row.high_findings || 0), 0)
const findingsPending = computed(() => !!catalog.data.value?.findings_pending)
const checking = (group: SourceGroup) => findingsPending.value && group.rows.some(row => row.high_findings === undefined)
const selectedIn = (rows: RegistrySkill[]) => rows.filter(row => inboxSelection.names.value.includes(row.name)).length
function groupChecked(rows: RegistrySkill[]) {
  const count = selectedIn(rows)
  return count === 0 ? false : count === rows.length ? true : 'indeterminate' as const
}
function searchGroup(group: SourceGroup, value: string) { groupSearch.value[group.id] = value; groupPage.value[group.id] = 1 }
const selectedInbox = computed(() => catalog.selectionRows.value.filter(row => inboxSelection.names.value.includes(row.name)).map(row => row.name))
const plural = (count: number) => `${count} ${count === 1 ? 'Skill' : 'Skills'}`
function clearSelection() {
  if (!groupedInbox.value) return skillsSelection.clear()
  inboxSelection.clear(catalog.selectionRows.value)
}
watch([recovery, catalog.data, updateCheck], ([operation, registry, check]) => {
  if (!operation || !registry || !check) return
  recovery.value = null
  const remaining = recoveryOperationItems(operation)
  if (operation.kind === 'update --all') check.start()
  else if (operation.kind === 'activate' && remaining.length) activateSelected(remaining)
  else if (operation.kind === 'sync-all' && remaining.length) openInstall(remaining)
  else if (operation.kind === 'deactivate-selected' && remaining.length) {
    void action.preview(operation.planned_targets?.length
      ? { kind: 'manageRemove', names: remaining, targets: operation.planned_targets }
      : { kind: 'deactivate', names: remaining })
  }
}, { immediate: true })

const complete = useTemplateRef('complete')
const skillsList = useTemplateRef('skillsList')
const knownNames = computed(() => new Set(catalog.rows.value.map(skill => skill.name)))
const missing = computed(() => skillsSelection.names.value.filter(name => !knownNames.value.has(name)))
const pages = computed(() => pageCount(catalog.result.value.total, CATALOG_PAGE_SIZE))
const groupKey = computed(() => groupBy.value === 'none' ? '' : groupBy.value)
watch([groupBy, groupedInbox], ([value, review]) => { if (!review && value !== 'none' && value !== 'source') catalog.sort.value = { column: value, direction: 'asc' } }, { immediate: true })
// Every filtered Skill of each group, across pages: a group's select-all checkbox selects only these.
const groupRows = computed(() => new Map(skillSections(catalog.selectionRows.value, groupKey.value).map(section => [section.name, section.skills])))
const groupScope = (name: string) => groupBy.value === 'none' ? catalog.selectionRows.value : groupRows.value.get(name) || []
const groupLabel = (name: string) => groupBy.value === 'none' ? undefined : `Select all ${plural(groupScope(name).length)} ${groupBy.value === 'source' ? 'from' : 'in'} ${name}`
const sections = computed(() => groupedInbox.value ? [] : skillSections(catalog.result.value.skills, groupKey.value))
let receiptDismissed = false
watch([action.phase, action.progress, catalog.loading, catalog.searching, complete], ([phase, progress, loading, searching, completion], [previous]) => {
  if (phase !== 'idle') {
    receiptDismissed = false
    return
  }
  if (previous === 'finished') receiptDismissed = true
  else if (previous && previous !== 'idle') reviewedGroups = undefined
  if (!receiptDismissed || !groupedInbox.value || loading || searching || progress === 'verifying') return
  receiptDismissed = false
  const review = reviewedGroups
  reviewedGroups = undefined
  const disclosures = new Map(Array.from(skillsList.value?.querySelectorAll<HTMLButtonElement>('button[data-inbox-group]') || [], button => [button.dataset.inboxGroup, button]))
  const removed = review?.names.find(name => !disclosures.has(name))
  const index = review && removed ? review.order.indexOf(removed) : -1
  const neighbours = review && index >= 0 ? [...review.order.slice(index + 1), ...review.order.slice(0, index).reverse()] : []
  const fallback = neighbours.map(name => disclosures.get(name)).find(Boolean)
  const target = completion?.querySelector('a') || fallback || (removed && !disclosures.size
    ? skillsList.value?.querySelector<HTMLInputElement>('input[type="search"]')
    : undefined)
  if (target) window.setTimeout(() => target.focus(), 0)
}, { flush: 'post' })
function updateFacets(value: typeof catalog.facets.value) { Object.assign(catalog.facets.value, value); catalog.changeFilter() }
const filters = useTemplateRef('filters')
async function clearFilters() {
  catalog.query.value = ''
  catalog.sourceQuery.value = ''
  if (!groupedInbox.value) catalog.installMode.value = 'all'
  updateFacets({ areas: [], tags: [], lifecycle: '', installed: '', columns: {} })
  await nextTick()
  filters.value?.focusSearch()
}
const wizardOpen = ref(false)
const wizardKey = ref(0)
const wizardMembers = ref<string[]>([])
function openPackWizard(names: string[]) { if (!action.blockIfWorkspaceUnavailable()) { wizardMembers.value = [...names]; wizardKey.value++; wizardOpen.value = true } }
watch(wizardOpen, open => { if (!open) action.cancel() })
function saveWizard(pack: { name: string; description?: string; members: string[] }) {
  if (action.phase.value !== 'idle') return
  void action.preview({ kind: 'packCreate', ...pack })
}
const tagsOpen = ref(false)
const tagNames = ref<string[]>([])
const actionCtx = { openPackWizard, installOpen: openInstall, activateSelected, preview: action.preview, editTags: (names: string[]) => { if (!action.blockIfWorkspaceUnavailable()) { tagNames.value = [...names]; tagsOpen.value = true } } }
</script>
<template>
  <section ref="skillsList" class="catalog">
    <div v-show="!catalog.loading.value" class="view-heading">
      <p>{{ groupedInbox ? 'Review new Skills before they reach your agents.' : 'Your Skills, one place.' }}</p>
      <div v-if="groupedInbox" class="sb-toolbar">
        <WorkspaceActionTooltip :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }">
          <UButton :to="operationBusy || workspaceBlocked ? undefined : '/ingest'" icon="i-lucide-plus" label="Add a source" :disabled="operationBusy || workspaceBlocked" @click="action.blockIfWorkspaceUnavailable()" />
        </WorkspaceActionTooltip>
      </div>
      <div v-else class="sb-toolbar">
        <UpdateCheckButton ref="updateCheck" :skills="catalog.data.value?.skills || []" :workspace-error="catalog.error.value" @blocked="action.blockIfWorkspaceUnavailable" />
        <WorkspaceActionTooltip :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }">
          <UDropdownMenu :items="inventoryMenu" :disabled="operationBusy || workspaceBlocked">
            <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" aria-label="Skills list actions" :disabled="operationBusy || workspaceBlocked" @click="action.blockIfWorkspaceUnavailable()" />
          </UDropdownMenu>
        </WorkspaceActionTooltip>
        <WorkspaceActionTooltip :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }">
          <UButton :to="operationBusy || workspaceBlocked ? undefined : '/ingest'" icon="i-lucide-plus" label="Add a source" :disabled="operationBusy || workspaceBlocked" @click="action.blockIfWorkspaceUnavailable()" />
        </WorkspaceActionTooltip>
      </div>
    </div>
    <WorkspaceLoadError v-if="!catalog.loading.value && catalog.error.value" :cause="catalog.error.value"
      :title="groupedInbox ? 'Unable to load Inbox review' : 'Unable to load Skills'" @retry="catalog.refresh()" />
    <AuditStatus :state="catalog.auditState.value" :previous="!!catalog.auditRows.value" :has-targets="!!catalog.harnesses.value.length" />
    <LoadingSkeleton v-if="catalog.loading.value" :label="catalog.refreshing.value ? 'Refreshing Skills' : 'Loading Skills'" shape="table" :rows="8" :columns="6" />
    <template v-else-if="catalog.data.value || !catalog.error.value">
    <FirstRunPanel :skills="catalog.data.value?.skills" :audit="catalog.auditRows.value || undefined" :workspace="catalog.data.value?.workspace?.name" :workspace-blocked="workspaceBlocked" @adopt="openImport()" />
    <SkillLoadFailures :failures="catalog.data.value?.load_failures" />
    <SkillFilters
      ref="filters"
      :inbox="groupedInbox"
      v-model:query="catalog.query.value"
      v-model:source-query="catalog.sourceQuery.value"
      :sources="sources"
      :facets="catalog.facets.value"
      :areas="catalog.areas.value"
      :tags="catalog.tags.value"
      :harnesses="catalog.harnesses.value"
      @facets="updateFacets"
    />
    <div class="inventory-meta">
      <span>
        {{ plural(catalog.result.value.total) }}<UPopover>
          <button type="button" class="ml-1 underline decoration-dotted">· installed in {{ installedAgents.length }} {{ installedAgents.length === 1 ? 'agent' : 'agents' }}</button>
          <template #content><div class="p-3 flex flex-col gap-2"><AgentTargetLabel v-for="agent in installedAgents" :key="agent" :target="agent" /></div></template>
        </UPopover>
      </span>
      <span class="inline-flex items-center gap-2">Updated {{ updated }} ·
      <UTooltip :text="`Snapshot: ${catalog.data.value?.generated || 'loading'}. Refresh checks external changes.`">
        <UButton
          color="neutral"
          variant="link"
          size="xs"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          @click="catalog.refresh()"
        />
      </UTooltip>
      </span>
    </div>
    <div v-if="catalog.refreshed.value" role="status" class="sb-notice flex items-center gap-3 mb-3">
      <span>Skills refreshed</span>
      <UButton color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Dismiss refresh result" @click="catalog.refreshed.value = false" />
    </div>
    <UAlert v-if="!catalog.error.value && externalChanges" color="warning" variant="subtle" :title="externalChanges" class="my-4"><template #actions><UButton to="/audit" color="warning" variant="link" label="Review Installations" /></template></UAlert>
    <WorkspaceLoadError v-if="catalog.searchError.value" :cause="catalog.searchError.value" title="Unable to search Skills" @retry="catalog.refresh()" />
    <LoadingSkeleton v-if="catalog.searching.value" label="Searching Skills" shape="table" :rows="8" :columns="6" />
    <template v-else-if="catalog.data.value && !catalog.packsError.value && !catalog.searchError.value">
      <div class="sb-toolbar table-mode-bar">
        <USelect v-if="!groupedInbox" v-model="catalog.installMode.value" :disabled="!catalog.auditRows.value" :items="INSTALL_MODE_ITEMS" aria-label="Installation type" class="w-40" />
        <USelect v-if="!groupedInbox" v-model="groupBy" :items="[{ label: 'No grouping', value: 'none' }, { label: 'Group by Source', value: 'source' }, { label: 'Group by Bundle', value: 'library' }, { label: 'Group by Status', value: 'lifecycle' }]" aria-label="Group Skills" />
        <div class="ml-auto"><ColumnsMenu :key="String(groupedInbox)" :review="groupedInbox" /></div>
      </div>
      <section v-for="(group, index) in groups" :key="group.id" class="skill-group-block">
        <div class="inbox-group">
          <UCheckbox :model-value="groupChecked(matching(group))" :aria-label="searchedIn(group) ? `Select ${plural(matching(group).length)} matching the search in ${group.title}` : `Select ${group.title}`" :disabled="!matching(group).length" @update:model-value="inboxSelection.toggleAll(matching(group))" />
          <h2 class="grow flex flex-wrap items-center gap-2">
            <UButton color="neutral" variant="ghost" :icon="expanded.has(group.id) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" :aria-expanded="expanded.has(group.id)" :aria-controls="`source-group-${index}`" :data-inbox-group="group.id" :label="group.title" @click="toggleGroup(group.id)" />
            <UBadge color="neutral" variant="subtle">{{ group.rows.length }} in Inbox</UBadge>
            <UBadge v-if="group.active" color="success" variant="subtle">{{ group.active }} of {{ group.total }} active</UBadge>
            <UBadge v-if="group.bundles.size" color="info" variant="subtle">{{ group.bundles.size === 1 ? 'Bundle' : `${group.bundles.size} Bundles` }}</UBadge>
            <StatusBadge v-if="risky(group)" color="error" icon="i-lucide-shield-alert">{{ highLabel(risky(group)) }}</StatusBadge>
            <StatusBadge v-if="checking(group)" :icon="catalog.findingsStalled.value ? 'i-lucide-refresh-cw' : 'i-lucide-loader-circle'" role="status">{{ catalog.findingsStalled.value ? 'Findings not checked · Refresh to retry' : 'Checking findings…' }}</StatusBadge>
          </h2>
          <span class="group-counts text-sm text-muted" :aria-label="`${group.title}: ${selectedIn(group.rows)} selected, ${matching(group).length} matching, ${group.rows.length} in Inbox`">{{ selectedIn(group.rows) }} selected / {{ matching(group).length }} matching / {{ group.rows.length }} in Inbox</span>
        </div>
        <div v-if="expanded.has(group.id)" :id="`source-group-${index}`" class="source-group-body">
          <div class="sb-toolbar">
            <UInput :model-value="groupSearch[group.id] || ''" type="search" icon="i-lucide-search" :aria-label="`Search in ${group.title}`" placeholder="Find a Skill in this Source…" class="w-72" @update:model-value="searchGroup(group, String($event))" />
            <span v-if="searchedIn(group)" role="status" class="text-sm text-muted">The Source checkbox selects only the {{ plural(matching(group).length) }} matching the search.</span>
          </div>
          <SkillTable
            :rows="visibleRows(group)"
            :bundles="group.bundles"
            review
            :findings-pending="findingsPending" :findings-stalled="catalog.findingsStalled.value"
            :update-names="updates.names.value"
            :facet-rows="catalog.rows.value"
            :selected="inboxSelection.names.value"
            :selection-rows="matching(group)"
            :audit-rows="catalog.auditRows.value"
            :audit-state="catalog.auditState.value"
            :harnesses="catalog.harnesses.value"
            :phrase="catalog.phrase.value"
            :description-only="catalog.descriptionOnly.value"
            :ctx="actionCtx"
            :workspace-blocked="workspaceBlocked"
            @toggle="inboxSelection.toggle($event)"
            @toggle-all="inboxSelection.toggleAll($event)"
            @install="openInstall([$event.name])"
            @action="action.preview"
            @read="read"
          />
          <PagerNav :model-value="Math.min(groupPage[group.id] || 1, Math.max(1, groupPages(group)))" :pages="groupPages(group)" :label="`Pages of ${group.title}`" @update:model-value="groupPage[group.id] = $event" />
        </div>
      </section>
      <section v-for="section in sections" :key="section.name" class="skill-group-block">
        <h2 v-if="groupBy !== 'none'" class="group-heading">{{ section.name }}<span>{{ groupRows.get(section.name)?.length ?? section.skills.length }}</span></h2>
        <SkillTable
          :rows="section.skills"
          :update-names="updates.names.value"
          :facet-rows="catalog.rows.value"
          :facets="catalog.facets.value"
          :hide-library="groupBy === 'library'"
          @facets="updateFacets"
          @sort="catalog.sort.value = $event"
          @group="groupBy = $event"
          :selected="skillsSelection.names.value"
          :selection-rows="groupScope(section.name)"
          :select-all-label="groupLabel(section.name)"
          :audit-rows="catalog.auditRows.value"
          :audit-state="catalog.auditState.value"
          :harnesses="catalog.harnesses.value"
          :phrase="catalog.phrase.value"
          :description-only="catalog.descriptionOnly.value"
          :ctx="actionCtx"
          :workspace-blocked="workspaceBlocked"
          @toggle="skillsSelection.toggle($event, catalog.rows.value)"
          @toggle-all="skillsSelection.toggleAll($event)"
          @install="openInstall([$event.name])"
          @action="action.preview"
          @read="read"
        />
      </section>
      <div v-if="groupedInbox && !catalog.inboxRows.value.length" ref="complete" class="empty">
        <p role="status">Inbox review complete</p>
        <div class="sb-action-row"><UButton to="/ingest" variant="link" label="Back to Inbox" /></div>
      </div>
      <div v-else-if="!catalog.result.value.total" class="empty">
        <UIcon name="i-lucide-search" class="size-6 mb-3" />
        <p>{{ catalog.filterRows.value.length ? 'No skills match your search.' : 'Your Skill collection starts here.' }}</p>
        <UButton v-if="catalog.filterRows.value.length" variant="link" label="Clear filters" @click="clearFilters" />
        <WorkspaceActionTooltip v-else :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton :to="operationBusy || workspaceBlocked ? undefined : '/ingest'" variant="link" label="Add your first skill" :disabled="operationBusy || workspaceBlocked" @click="action.blockIfWorkspaceUnavailable()" /></WorkspaceActionTooltip>
      </div>
      <PagerNav v-if="!groupedInbox" v-model="catalog.page.value" :pages="pages" label="Skill pages" />
    </template>
    <SelectionBar :names="groupedInbox ? selectedInbox : skillsSelection.names.value" :missing="groupedInbox ? [] : missing" :skills="catalog.rows.value" :ctx="actionCtx" :workspace-blocked="workspaceBlocked" @clear="clearSelection">
      <template v-if="groupedInbox" #actions><WorkspaceActionTooltip :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton :label="`Activate ${plural(selectedInbox.length)}`" :disabled="operationBusy || workspaceBlocked" @click="activateSelected(selectedInbox)" /></WorkspaceActionTooltip></template>
    </SelectionBar>
    </template>
    <ManageAgentsDialog v-if="installOpen"
      v-model:open="installOpen"
      :names="installNames"
      :workspace-error="catalog.error.value"
    />
    <SkillReaderDialog v-model:open="readerOpen" :name="readerName" />
    <TagEditorDialog v-if="tagsOpen" v-model:open="tagsOpen" :names="tagNames" />
    <UModal
      :key="wizardKey"
      v-model:open="wizardOpen"
      title="New Pack"
      :dismissible="action.phase.value !== 'executing' && !reviewBusy"
      :close="action.phase.value === 'executing' || reviewBusy ? { disabled: true } : true"
      :ui="{ content: 'sm:max-w-4xl' }"
      :description="action.phase.value === 'idle' ? 'Choose Skills from your collection. Pack membership does not change installations.' : undefined"
    >
      <template #body>
        <ActionPlanDialog v-if="action.phase.value !== 'idle'" :action="action" :embedded="true" @busy="reviewBusy = $event" @back="wizardOpen = true" />
        <div v-show="action.phase.value === 'idle'">
        <PackWizard
          :key="wizardKey"
          :selected="wizardMembers"
          :skills="catalog.rows.value"
          :busy="action.phase.value !== 'idle'"
          @save="saveWizard"
          @cancel="wizardOpen = false"
        />
        </div>
      </template>
    </UModal>
    <UModal v-model:open="auditOpen" title="Duplicate Skills" description="Read-only evidence for reviewing your collection.">
      <template #body><DuplicateAudit /></template>
    </UModal>
    <ActionPlanDialog v-if="!wizardOpen" :action="action" />
  </section>
</template>
<style scoped>
.view-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
.view-heading p { color: var(--sb-muted); font-size: 14px; }
.inventory-meta { display: flex; align-items: center; justify-content: space-between; margin: 12px 0 2px; color: var(--sb-muted); font-size: 12px; }
.table-mode-bar { margin: 10px 0; }
.source-group-body { padding: 8px 0 12px 32px; display: grid; gap: 8px; }
.inbox-group { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 6px 8px; border-bottom: 1px solid var(--sb-line); }
.group-counts { white-space: nowrap; }
@media (max-width: 640px) {
  .inbox-group { flex-wrap: wrap; }
  .inbox-group h2 { flex: 1 1 0; min-width: 0; }
  .inbox-group h2 :deep(button), .inbox-group h2 :deep(button *) { white-space: normal; text-align: left; overflow-wrap: anywhere; }
  .group-counts { flex-basis: 100%; padding-left: 32px; white-space: normal; }
}
.group-heading { margin: 14px 0 2px; color: var(--sb-muted); font-size: 11px; font-weight: 600; letter-spacing: .045em; text-transform: uppercase; }
.group-heading span { margin-left: 8px; font-weight: 400; }
</style>
