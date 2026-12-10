<script setup lang="ts">
import LoadingSkeleton from '../LoadingSkeleton.vue'
import type { ActionIntent, Pack, PacksResponse, RegistryResponse } from '#shared/types/pitbox'
import PackEditor from './PackEditor.vue'
import PackNextSteps from './PackNextSteps.vue'
import ManageAgentsDialog from '../skills/ManageAgentsDialog.vue'
import OverlapDisclosure from '../skills/OverlapDisclosure.vue'
import ActionPlanDialog from '../actions/ActionPlanDialog.vue'
import WorkspaceLoadError from '../actions/WorkspaceLoadError.vue'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import { observeWorkspaceReads } from '../../composables/useOperations'
import { useFeedback } from '../../composables/useFeedback'
import { useSkillSelection } from '../../composables/useSkillSelection'
const { data, pending, error, refresh } = useLazyFetch<PacksResponse>('/api/packs', { key: 'packs' })
observeWorkspaceReads(() => data.value)
const { data: registry, pending: registryPending, error: registryError, refresh: refreshRegistry } = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
const selection = useSkillSelection()
const feedback = useFeedback()
const sharing = ref<Pack | null>(null)
const sharingManage = ref(false)
const sharingBusy = ref(false)
const deleting = ref<Pack | null>(null)
const managedPack = ref<Pack | null>(null)
const manageOpen = ref(false)
const route = useRoute()
const editing = ref<Pack | null>(null)
const editorKey = ref(0)
const showEditor = ref(route.query.fromSelection === '1')
const overlapMembers = ref<string[]>([...selection.names.value])
const detailError = ref('')
const query = ref(typeof route.query.pack === 'string' ? route.query.pack : '')
const loading = computed(() => pending.value && !data.value)
const visible = computed(() => (data.value?.packs || []).filter(pack => pack.name.toLowerCase().includes(query.value.toLowerCase())))
const reviewBusy = ref(false)
const workspaceError = computed(() => registryError.value || error.value)
const action = useActionPlan(async () => { await refresh() }, () => workspaceError.value)
watch(showEditor, open => { if (!open) action.cancel() })
watch(showEditor, (open) => { if (!open) editing.value = null })

function retryWorkspace() {
  return Promise.all([refreshRegistry(), refresh()])
}

function create() {
  if (action.blockIfWorkspaceUnavailable()) return
  editing.value = null
  overlapMembers.value = [...selection.names.value]
  editorKey.value++
  showEditor.value = true
}
async function edit(name: string) {
  if (action.blockIfWorkspaceUnavailable()) return
  detailError.value = ''
  try {
    const { pack } = await $fetch<{ pack: Pack }>('/api/packs/detail', { query: { name } })
    editing.value = pack
    overlapMembers.value = [...pack.members]
    editorKey.value++
    showEditor.value = true
  } catch (cause) {
    detailError.value = feedback.failure('Open Pack', cause)
  }
}
function save(pack: Pack, isEditing: boolean) {
  if (action.phase.value !== 'idle') return
  overlapMembers.value = [...pack.members]
  void action.preview({ kind: isEditing ? 'packUpdate' : 'packCreate', ...pack })
}
function reviewDeletion() {
  if (!deleting.value || action.phase.value !== 'idle') return
  const name = deleting.value.name
  deleting.value = null
  void action.preview({ kind: 'packDelete', name })
}
// Export and publish go through the same reviewed action plan as every other Pack change.
function share(intent: ActionIntent) {
  if (action.phase.value !== 'idle' || action.blockIfWorkspaceUnavailable()) return
  sharing.value = null
  void action.preview(intent)
}
function packMenu(pack: Pack) {
  return [
    { label: 'Manage in agents', icon: 'i-lucide-settings-2', onSelect: () => { managedPack.value = pack; manageOpen.value = true } },
    { label: 'Share as repository', icon: 'i-lucide-share-2', onSelect: () => { sharingManage.value = false; sharing.value = pack } },
    { label: 'Edit members', icon: 'i-lucide-pencil', onSelect: () => edit(pack.name) },
    {
      label: 'Delete Pack\u2026',
      icon: 'i-lucide-trash-2',
      color: 'error' as const,
      disabled: action.phase.value !== 'idle',
      onSelect: () => { deleting.value = pack }
    }
  ].map(item => ({ ...item, disabled: !!workspaceError.value || item.disabled, onSelect: () => { if (!action.blockIfWorkspaceUnavailable()) void item.onSelect() } }))
}
</script>
<template>
  <section>
    <div class="view-heading">
      <p>Your named collections of Skills. Install or publish them as one.</p>
      <WorkspaceActionTooltip :blocked="!!workspaceError" write v-slot="{ busy: operationBusy }"><UButton icon="i-lucide-plus" label="Create pack" :disabled="operationBusy || !!workspaceError" @click="create" /></WorkspaceActionTooltip>
    </div>
    <div class="sb-toolbar mb-5" role="search" aria-label="Search packs">
      <UInput v-model="query" type="search" icon="i-lucide-search" aria-label="Search packs" placeholder="Search packs…" class="flex-1" />
      <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" aria-label="Refresh packs" :loading="pending" @click="refresh()" />
    </div>
    <WorkspaceLoadError v-if="registryError || error" :cause="registryError || error" title="Workspace data for Packs is unavailable" :pending="registryPending || pending" @retry="retryWorkspace" />
    <UAlert v-if="detailError" color="error" variant="subtle" title="Unable to open Pack" :description="detailError" />
    <LoadingSkeleton v-if="loading" label="Loading packs" shape="table" :rows="4" :columns="3" />
    <ul v-else class="pack-list">
      <li v-for="pack in visible" :key="pack.name">
        <UIcon name="i-lucide-layers" class="size-5 text-muted shrink-0" />
        <button class="pack-open" :disabled="!!workspaceError" :title="workspaceError ? 'Repair the workspace first' : undefined" @click="edit(pack.name)">
          <strong>{{ pack.name }}</strong>
          <span>{{ pack.description || 'No description' }}</span>
        </button>
        <UBadge color="neutral">{{ pack.members.length }} {{ pack.members.length === 1 ? 'Skill' : 'Skills' }}</UBadge>
        <WorkspaceActionTooltip :blocked="!!workspaceError" row write v-slot="{ busy: operationBusy }">
          <UDropdownMenu :items="packMenu(pack)" :disabled="operationBusy || !!workspaceError">
            <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" :disabled="operationBusy || !!workspaceError" :aria-label="`Actions for ${pack.name}`" @click="action.blockIfWorkspaceUnavailable()" />
          </UDropdownMenu>
        </WorkspaceActionTooltip>
      </li>
    </ul>
    <div v-if="!loading && !error && !visible.length" class="empty">
      <UIcon name="i-lucide-layers" class="size-7 mb-3" />
      <p>{{ query ? 'No matching packs.' : 'Build a pack for a task, team or project.' }}</p>
      <UButton v-if="!query" color="neutral" variant="link" label="Select skills from your collection" to="/" />
    </div>
    <UModal
      v-model:open="showEditor"
      :title="editing ? `Edit Pack &quot;${editing.name}&quot;` : 'New Pack'"
      :dismissible="action.phase.value !== 'executing' && !reviewBusy"
      :close="action.phase.value === 'executing' || reviewBusy ? { disabled: true } : true"
      :ui="{ content: 'sm:max-w-4xl' }"
      :description="action.phase.value === 'idle' ? 'Choose Skills from your collection. Pack membership does not change installations.' : undefined"
    >
      <template #body>
        <ActionPlanDialog v-if="action.phase.value !== 'idle'" :action="action" :embedded="true" @busy="reviewBusy = $event" @back="showEditor = true" />
        <div v-show="action.phase.value === 'idle'">
        <LoadingSkeleton v-if="registryPending" label="Loading available Skills" shape="table" :rows="5" :columns="3" />
        <WorkspaceLoadError v-else-if="workspaceError" :cause="workspaceError" title="Workspace data for Packs is unavailable" @retry="retryWorkspace" />
        <template v-else-if="registry">
          <PackEditor
            :key="editorKey"
            :pack="editing"
            :skills="registry.skills"
            :initial-members="editing ? [] : selection.names.value"
            :busy="action.phase.value !== 'idle'"
            @save="save"
            @cancel="showEditor = false"
            @members="overlapMembers = $event"
          />
          <OverlapDisclosure :key="editorKey" class="text-sm text-muted mt-5" summary="Similar Skills in this Pack" :pack="true" :members="overlapMembers" />
        </template>
        </div>
      </template>
    </UModal>
    <UModal :open="!!deleting" :title="`Delete Pack &quot;${deleting?.name || ''}&quot;?`" description="Only the Pack is deleted. Its Skills and their installations stay untouched." @update:open="value => { if (!value) deleting = null }">
      <template #body><p>{{ deleting?.members.length }} Skills belong to this Pack.</p><p>Only the Pack is deleted. Its Skills and their installations stay untouched.</p></template>
      <template #footer><UButton color="neutral" variant="outline" label="Cancel" @click="deleting = null" /><WorkspaceActionTooltip write v-slot="{ busy: operationBusy }"><UButton :disabled="operationBusy" color="error" label="Confirm deletion" @click="reviewDeletion" /></WorkspaceActionTooltip></template>
    </UModal>
    <UModal :open="!!sharing" :title="sharingManage ? 'Manage in agents' : 'Share as repository'" :dismissible="!sharingBusy" :close="sharingBusy ? { disabled: true } : true" :description="sharingManage ? undefined : 'Publish a Pack as its own GitHub repository for your team.'" @update:open="value => { if (!value) sharing = null }"><template #body><ManageAgentsDialog v-if="sharing && sharingManage" :key="sharing.name" v-model:open="sharingManage" :names="sharing.members" :pack="sharing.name" :embedded="true" @busy="sharingBusy = $event" /><PackNextSteps v-else-if="sharing" :name="sharing.name" :members="sharing.members" :published="sharing.published" @install="sharingManage = true" @export="repo => share({ kind: 'packExport', name: sharing!.name, repo })" @publish="(repo, visibility) => share({ kind: 'packPublish', name: sharing!.name, repo, visibility })" /></template></UModal>
    <ManageAgentsDialog v-if="managedPack" :key="managedPack.name" v-model:open="manageOpen" :names="managedPack.members" :pack="managedPack.name" />
    <ActionPlanDialog v-if="!showEditor" :action="action" />
  </section>
</template>
<style scoped>
.view-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
.view-heading p { color: var(--sb-muted); font-size: 14px; }
.pack-list { list-style: none; padding: 0; }
.pack-list li { display: flex; align-items: center; gap: 12px; padding: 12px 8px; border-bottom: 1px solid var(--sb-line); }
.pack-open { flex: 1; min-width: 0; text-align: left; cursor: pointer; }
.pack-open strong { display: block; font-size: 14px; font-weight: 500; overflow-wrap: anywhere; }
.pack-open span { font-size: 13px; color: var(--sb-muted); }
</style>
