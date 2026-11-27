<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'
import { actionError } from '#shared/actionError'

function openImport() { return navigateTo('/skills/import') }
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
import { useSkillCatalog } from '../composables/useSkillCatalog'
import { useSkillSelection } from '../composables/useSkillSelection'
import { CATALOG_PAGE_SIZE, pageCount } from '../utils/view/paging'
import AuditStatus from '../components/installations/AuditStatus.vue'
import AgentTargetLabel from '../components/brand/AgentTargetLabel.vue'
import { snapshotAge, snapshotMessage, installedAgentIds } from '../utils/snapshotSummary'
import { skillSource } from '../utils/skillSource'
import type { RegistrySkill } from '#shared/types/pitbox'

const catalog = useSkillCatalog()
const sources = computed(() => [...new Set(catalog.filterRows.value.map(row => skillSource(row).repository).filter((value): value is string => !!value))].sort())
const installedAgents = computed(() => installedAgentIds(catalog.rows.value))
const externalChanges = computed(() => snapshotMessage(catalog.auditState.value, catalog.auditRows.value || []))
const updated = computed(() => snapshotAge(catalog.data.value?.generated))
const updates = useUpdateCheck()
const skillsSelection = useSkillSelection()
const inboxSelection = useSkillSelection('inbox')
const selection = computed(() => catalog.review.value ? inboxSelection : skillsSelection)
const reviewBusy = ref(false)
const action = useActionPlan(async () => { await refreshNuxtData(['registry', 'harness-audit']) })

const auditOpen = ref(false)
const inventoryMenu = [
  { label: 'Bring installed Skills', icon: 'i-lucide-download', onSelect: () => { void openImport() } },
  { label: 'Refresh Skills list', icon: 'i-lucide-refresh-cw', onSelect: () => catalog.refresh() },
  { label: 'Find duplicate candidates', icon: 'i-lucide-copy', onSelect: () => { auditOpen.value = true } }
]


const readerOpen = ref(false)
const readerName = ref('')
function read(name: string) { readerName.value = name; readerOpen.value = true }

const installOpen = ref(false)
const installNames = ref<string[]>([])
function openInstall(names: string[]) { installNames.value = [...names]; installOpen.value = true }
function activateSelected(names: string[]) {
  const selected = new Set(names)
  const inbox = catalog.rows.value.filter(row => selected.has(row.name) && row.lifecycle === 'inbox')
  if (!inbox.length) return
  if (groupedInbox.value) rememberReviewedGroups(sections.value.filter(section => section.skills.some(row => selected.has(row.name))).map(section => section.name))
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
  reviewedGroups = { names, order: sections.value.map(section => section.name) }
}
function activateLibrary(section: { name: string; skills: RegistrySkill[] }) {
  const librarySize = catalog.inboxRows.value.filter(row => row.library === section.name).length
  if (section.skills.length === librarySize) {
    rememberReviewedGroups([section.name])
    void action.preview({ kind: 'activateBatch', library: section.name })
  } else activateSelected(section.skills.map(row => row.name))
}
const selectedInbox = computed(() => catalog.selectionRows.value.filter(row => inboxSelection.names.value.includes(row.name)).map(row => row.name))
function clearSelection() {
  if (!groupedInbox.value) return skillsSelection.clear()
  const selected = new Set(selectedInbox.value)
  inboxSelection.names.value = inboxSelection.names.value.filter(name => !selected.has(name))
}
const complete = useTemplateRef('complete')
const skillsList = useTemplateRef('skillsList')
const knownNames = computed(() => new Set(catalog.rows.value.map(skill => skill.name)))
const missing = computed(() => skillsSelection.names.value.filter(name => !knownNames.value.has(name)))
const pages = computed(() => pageCount(catalog.result.value.total, CATALOG_PAGE_SIZE))
const groupKey = computed(() => groupBy.value === 'none' ? '' : groupBy.value)
watch([groupBy, groupedInbox], ([value, review]) => { if (!review && value !== 'none') catalog.sort.value = { column: value, direction: 'asc' } }, { immediate: true })
const groupTotals = computed(() => new Map(skillSections(catalog.selectionRows.value, groupKey.value).map(section => [section.name, section.skills.length])))
const sections = computed(() => skillSections(groupedInbox.value ? catalog.selectionRows.value : catalog.result.value.skills, groupKey.value))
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
function openPackWizard(names: string[]) { wizardMembers.value = [...names]; wizardKey.value++; wizardOpen.value = true }
watch(wizardOpen, open => { if (!open) action.cancel() })
function saveWizard(pack: { name: string; description?: string; members: string[] }) {
  if (action.phase.value !== 'idle') return
  void action.preview({ kind: 'packCreate', ...pack })
}
const tagsOpen = ref(false)
const tagNames = ref<string[]>([])
const actionCtx = { openPackWizard, installOpen: openInstall, activateSelected, preview: action.preview, editTags: (names: string[]) => { tagNames.value = [...names]; tagsOpen.value = true } }
</script>
<template>
  <section ref="skillsList" class="catalog">
    <div v-show="!catalog.loading.value" class="view-heading">
      <p>{{ groupedInbox ? 'Review new Skills before they reach your agents.' : 'Your Skills, one place.' }}</p>
      <div class="sb-toolbar">
        <UpdateCheckButton :skills="catalog.data.value?.skills || []" />
        <UDropdownMenu :items="inventoryMenu">
          <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" aria-label="Skills list actions" />
        </UDropdownMenu>
        <UButton to="/ingest" icon="i-lucide-plus" label="Add skill" />
      </div>
    </div>
    <LoadingSkeleton v-if="catalog.loading.value" :label="catalog.refreshing.value ? 'Refreshing Skills' : 'Loading Skills'" shape="table" :rows="8" :columns="6" />
    <template v-else>
    <FirstRunPanel :skills="catalog.data.value?.skills" :audit="catalog.auditRows.value || undefined" :workspace="catalog.data.value?.workspace?.name" @adopt="openImport()" />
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
        {{ catalog.result.value.total }} {{ catalog.result.value.total === 1 ? 'skill' : 'skills' }}<UPopover>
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
    <UAlert v-if="catalog.auditState.value === 'error' || externalChanges" :color="catalog.auditState.value === 'error' ? 'error' : 'warning'" variant="subtle" :title="externalChanges" class="my-4"><template #actions><UButton v-if="catalog.auditState.value !== 'error'" to="/audit" color="warning" variant="link" label="Review Installations" /></template></UAlert>
    <UAlert
      v-if="catalog.error.value || catalog.packsError.value || catalog.refreshError.value || catalog.searchError.value"
      color="error"
      variant="subtle"
      title="Unable to load Skills"
      :description="catalog.refreshError.value || catalog.searchError.value || actionError(catalog.error.value || catalog.packsError.value)"
      class="my-4"
    />
    <LoadingSkeleton v-if="catalog.searching.value" label="Searching Skills" shape="table" :rows="8" :columns="6" />
    <template v-else-if="catalog.data.value && !catalog.packsError.value && !catalog.searchError.value">
      <div class="sb-toolbar table-mode-bar">
        <USelect v-if="!groupedInbox" v-model="catalog.installMode.value" :disabled="!catalog.auditRows.value" :items="INSTALL_MODE_ITEMS" aria-label="Installation type" class="w-40" />
        <USelect v-if="!groupedInbox" v-model="groupBy" :items="[{ label: 'No grouping', value: 'none' }, { label: 'Group by Library', value: 'library' }, { label: 'Group by Status', value: 'lifecycle' }]" aria-label="Group Skills" />
        <div class="ml-auto"><ColumnsMenu /></div>
      </div>
      <div v-if="['loading', 'refreshing', 'busy', 'unknown', 'stale'].includes(catalog.auditState.value)" class="sb-notice mb-3" role="status">
        <AuditStatus :state="catalog.auditState.value" :previous="!!catalog.auditRows.value" />
        <p v-if="catalog.auditState.value === 'busy'">Another Pitbox operation is using the workspace. Retry the installation check shortly.</p>
        <p v-else-if="catalog.auditState.value === 'error'">Installation verification is unavailable. Refresh to retry. Previous results are not current verification.</p>
        <p v-else-if="catalog.auditState.value === 'stale'">Refresh to verify current installations.</p>
      </div>
      <section v-for="section in sections" :key="section.name" class="skill-group-block">
        <div v-if="groupedInbox" class="inbox-group">
          <UCheckbox :model-value="section.skills.every(row => selection.names.value.includes(row.name)) ? true : section.skills.some(row => selection.names.value.includes(row.name)) ? 'indeterminate' : false" :aria-label="'Select ' + section.name" @update:model-value="selection.toggleAll(section.skills)" />
          <h2 class="grow flex items-center gap-2">
            <UButton color="neutral" variant="ghost" :icon="expanded.has(section.name) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" :aria-expanded="expanded.has(section.name)" :data-inbox-group="section.name" :label="section.name" @click="toggleGroup(section.name)" />
            <UBadge color="neutral" variant="subtle">{{ section.skills.length }} {{ section.skills.length === 1 ? 'Skill' : 'Skills' }}</UBadge>
          </h2>
          <UButton v-if="expanded.has(section.name)" color="neutral" variant="outline" :label="'Review all ' + section.skills.length + (section.skills.length === 1 ? ' Skill' : ' Skills')" @click="activateLibrary(section)" />
        </div>
        <h2 v-else-if="groupBy !== 'none'" class="group-heading">{{ section.name }}<span>{{ groupTotals.get(section.name) ?? section.skills.length }}</span></h2>
        <SkillTable
          v-if="!groupedInbox || expanded.has(section.name)"
          :rows="section.skills"
          :update-names="updates.names.value"
          :facet-rows="catalog.rows.value"
          :facets="groupedInbox ? undefined : catalog.facets.value"
          :hide-library="groupBy === 'library'"
          @facets="updateFacets"
          @sort="catalog.sort.value = $event"
          @group="groupBy = $event"
          :selected="selection.names.value"
          :selection-rows="groupedInbox ? section.skills : catalog.selectionRows.value"
          :audit-rows="catalog.auditRows.value"
          :audit-state="catalog.auditState.value"
          :harnesses="catalog.harnesses.value"
          :phrase="catalog.phrase.value"
          :description-only="catalog.descriptionOnly.value"
          :ctx="actionCtx"
          @toggle="selection.toggle($event, catalog.rows.value)"
          @toggle-all="selection.toggleAll($event)"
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
        <UButton v-else to="/ingest" variant="link" label="Add your first skill" />
      </div>
      <PagerNav v-if="!groupedInbox" v-model="catalog.page.value" :pages="pages" label="Skill pages" />
    </template>
    <SelectionBar :names="groupedInbox ? selectedInbox : selection.names.value" :missing="groupedInbox ? [] : missing" :skills="catalog.rows.value" :ctx="actionCtx" @clear="clearSelection">
      <template v-if="groupedInbox" #actions><UButton label="Activate selected" @click="activateSelected(selectedInbox)" /></template>
    </SelectionBar>
    </template>
    <ManageAgentsDialog v-if="installOpen"
      v-model:open="installOpen"
      :names="installNames"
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
    <UModal v-model:open="auditOpen" title="Duplicate candidates" description="Read-only evidence for reviewing your collection.">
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
.inbox-group { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 6px 8px; border-bottom: 1px solid var(--sb-line); }
.group-heading { margin: 14px 0 2px; color: var(--sb-muted); font-size: 11px; font-weight: 600; letter-spacing: .045em; text-transform: uppercase; }
.group-heading span { margin-left: 8px; font-weight: 400; }
</style>
