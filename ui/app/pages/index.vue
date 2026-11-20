<script setup lang="ts">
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

const catalog = useSkillCatalog()
const sources = computed(() => [...new Set(catalog.rows.value.map(row => skillSource(row).repository).filter((value): value is string => !!value))].sort())
const installedAgents = computed(() => installedAgentIds(catalog.rows.value))
const externalChanges = computed(() => snapshotMessage(catalog.auditState.value, catalog.auditRows.value || []))
const updated = computed(() => snapshotAge(catalog.data.value?.generated))
const updates = useUpdateCheck()
const selection = useSkillSelection()
const reviewBusy = ref(false)
const action = useActionPlan(async () => { await refreshNuxtData(['registry', 'harness-audit']) })

const auditOpen = ref(false)
const inventoryMenu = [
  { label: 'Bring installed Skills', icon: 'i-lucide-download', onSelect: () => { void openImport() } },
  { label: 'Refresh inventory', icon: 'i-lucide-refresh-cw', onSelect: () => catalog.refresh() },
  { label: 'Find duplicate candidates', icon: 'i-lucide-copy', onSelect: () => { auditOpen.value = true } }
]


const readerOpen = ref(false)
const readerName = ref('')
function read(name: string) { readerName.value = name; readerOpen.value = true }

const installOpen = ref(false)
const activationOnly = ref(false)
const installNames = ref<string[]>([])
function openInstall(names: string[], activateOnly = false) { activationOnly.value = activateOnly; installNames.value = [...names]; installOpen.value = true }


const groupBy = ref<'none' | 'library' | 'lifecycle'>('none')
const knownNames = computed(() => new Set(catalog.rows.value.map(skill => skill.name)))
const missing = computed(() => selection.names.value.filter(name => !knownNames.value.has(name)))
const pages = computed(() => pageCount(catalog.result.value.total, CATALOG_PAGE_SIZE))
const groupKey = computed(() => groupBy.value === 'none' ? '' : groupBy.value)
// Sort by the grouped column so each group is contiguous across pages; headings count the whole filtered result.
watch(groupBy, value => { if (value !== 'none') catalog.sort.value = { column: value, direction: 'asc' } })
const groupTotals = computed(() => new Map(skillSections(catalog.selectionRows.value, groupKey.value).map(section => [section.name, section.skills.length])))
const sections = computed(() => skillSections(catalog.result.value.skills, groupKey.value))
function updateFacets(value: typeof catalog.facets) { Object.assign(catalog.facets, value); catalog.changeFilter() }
watch(catalog.query, catalog.changeFilter)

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
const actionCtx = { openPackWizard, installOpen: openInstall, activateSelected: (names: string[]) => openInstall(names, true), preview: action.preview, editTags: (names: string[]) => { tagNames.value = [...names]; tagsOpen.value = true } }
</script>
<template>
  <section class="catalog">
    <div class="view-heading">
      <p>Your Skills, one place.</p>
      <div class="sb-toolbar">
        <UpdateCheckButton :skills="catalog.data.value?.skills || []" />
        <UDropdownMenu :items="inventoryMenu">
          <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" aria-label="Inventory actions" />
        </UDropdownMenu>
        <UButton to="/ingest" icon="i-lucide-plus" label="Add skill" />
      </div>
    </div>
    <FirstRunPanel :skills="catalog.data.value?.skills" :audit="catalog.auditRows.value || undefined" :workspace="catalog.data.value?.workspace?.name" @adopt="openImport()" />
    <SkillLoadFailures :failures="catalog.data.value?.load_failures" />
    <SkillFilters
      v-model:query="catalog.query.value"
      v-model:source-query="catalog.sourceQuery.value"
      :sources="sources"
      :facets="catalog.facets"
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
          :loading="catalog.refreshing.value"
          :disabled="catalog.pending.value"
          label="Refresh"
          @click="catalog.refresh()"
        />
      </UTooltip>
      </span>
    </div>
    <UAlert v-if="catalog.auditState.value === 'error' || externalChanges" :color="catalog.auditState.value === 'error' ? 'error' : 'warning'" variant="subtle" :title="externalChanges" class="my-4"><template #actions><UButton v-if="catalog.auditState.value !== 'error'" to="/audit" color="warning" variant="link" label="Review Installations" /></template></UAlert>
    <UAlert
      v-if="catalog.error.value || catalog.refreshError.value || catalog.searchError.value"
      color="error"
      variant="subtle"
      title="Unable to load Skills"
      :description="catalog.error.value?.message || catalog.refreshError.value || catalog.searchError.value"
      class="my-4"
    />
    <LoadingSkeleton v-if="catalog.pending.value && !catalog.data.value || catalog.searching.value" :label="catalog.searching.value ? 'Searching skills' : 'Loading skills'" shape="table" :rows="8" :columns="6" />
    <template v-else-if="catalog.data.value && !catalog.searchError.value">
      <div class="sb-toolbar table-mode-bar">
        <USelect v-model="catalog.installMode.value" :disabled="!catalog.auditRows.value" :items="INSTALL_MODE_ITEMS" aria-label="Installation type" class="w-40" />
        <USelect v-model="groupBy" :items="[{ label: 'No grouping', value: 'none' }, { label: 'Group by Library', value: 'library' }, { label: 'Group by Status', value: 'lifecycle' }]" aria-label="Group Skills" />
        <div class="ml-auto"><ColumnsMenu /></div>
      </div>
      <div v-if="['loading', 'refreshing', 'busy', 'unknown', 'stale'].includes(catalog.auditState.value)" class="sb-notice mb-3" role="status">
        <AuditStatus :state="catalog.auditState.value" :previous="!!catalog.auditRows.value" />
        <p v-if="catalog.auditState.value === 'busy'">Another Pitbox operation is using the workspace. Retry the installation check shortly.</p>
        <p v-else-if="catalog.auditState.value === 'error'">Installation verification is unavailable. Refresh to retry. Previous results are not current verification.</p>
        <p v-else-if="catalog.auditState.value === 'stale'">Refresh to verify current installations.</p>
      </div>
      <section v-for="section in sections" :key="section.name" class="skill-group-block">
        <h2 v-if="groupBy !== 'none'" class="group-heading">{{ section.name }}<span>{{ groupTotals.get(section.name) ?? section.skills.length }}</span></h2>
        <SkillTable
          :rows="section.skills"
          :update-names="updates.names.value"
          :facet-rows="catalog.rows.value"
          :facets="catalog.facets"
          @facets="updateFacets"
          @sort="catalog.sort.value = $event"
          @group="groupBy = $event"
          :selected="selection.names.value"
          :selection-rows="catalog.selectionRows.value"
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
      <div v-if="!catalog.result.value.total" class="empty">
        <UIcon name="i-lucide-search" class="size-6 mb-3" />
        <p>{{ catalog.rows.value.length ? 'No skills match your search.' : 'Your Skill collection starts here.' }}</p>
        <UButton v-if="!catalog.rows.value.length" to="/ingest" variant="link" label="Add your first skill" />
      </div>
      <PagerNav v-model="catalog.page.value" :pages="pages" label="Skill pages" />
    </template>
    <SelectionBar :names="selection.names.value" :missing="missing" :skills="catalog.rows.value" :ctx="actionCtx" @clear="selection.clear" />
    <ManageAgentsDialog v-if="installOpen"
      v-model:open="installOpen"
      :names="installNames"
      :activate-only="activationOnly"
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
      description="Choose Skills from your canonical collection. Membership does not change installations."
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
.group-heading { margin: 14px 0 2px; color: var(--sb-muted); font-size: 11px; font-weight: 600; letter-spacing: .045em; text-transform: uppercase; }
.group-heading span { margin-left: 8px; font-weight: 400; }
</style>
