<script setup lang="ts">
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import StatusBadge from '../StatusBadge.vue'
import LoadingSkeleton from '../LoadingSkeleton.vue'
import WorkspaceLoadError from '../actions/WorkspaceLoadError.vue'
import { workspaceErrorDetail } from '#shared/actionError'
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import type { AuditResponse, SkillDetail, PacksResponse } from '#shared/types/pitbox'
import SkillScanBlock from './SkillScanBlock.vue'
import ManageAgentsDialog from './ManageAgentsDialog.vue'
import SkillBundleViewer from './SkillBundleViewer.vue'
import SkillTextEditor from './SkillTextEditor.vue'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import InstallStateLabel from '../brand/InstallStateLabel.vue'
import TagEditorDialog from './TagEditorDialog.vue'
import LifecycleBadge from '../LifecycleBadge.vue'
import { installChips } from '../../utils/view/installChips'
import { auditTargetIds, isLinkedTarget } from '../../utils/harnessStorage'
import { installationState, installationDescription, rowAction } from '../../utils/installationHealth'
import ActionPlanDialog from '../actions/ActionPlanDialog.vue'
import { useActionPlan } from '../../composables/useActionPlan'
import { observeWorkspaceReads } from '../../composables/useOperations'
import { canActivate } from '../../utils/view/skillPath'
import { confirmDiscard } from '../../utils/skillEdit'
import { severityColor } from '../../utils/severity'
import { skillSource, sourceLayerLabel } from '../../utils/skillSource'
import { sourceDate } from '../../utils/view/sourceDate'
import { bundleName } from '../../utils/sourceKey'

const props = defineProps<{ name: string; standalone?: boolean; manage?: boolean }>()
const emit = defineEmits<{ dirty: [value: boolean]; busy: [value: boolean] }>()
const name = computed(() => props.name)
const { data, pending, error, refresh } = useLazyFetch<SkillDetail>('/api/skill-detail', { key: computed(() => `skill-detail:${name.value}`), query: { name } })
const { data: packs, error: packsError, pending: packsPending, refresh: refreshPacks } = useLazyFetch<PacksResponse>('/api/packs', { key: 'packs' })
const { data: audit, error: auditError, pending: auditPending, refresh: refreshAudit } = useLazyFetch<AuditResponse>('/api/harness-audit', { key: 'harness-audit' })
observeWorkspaceReads(() => audit?.value, () => packs?.value)
const workspaceError = computed(() => error.value || auditError?.value || packsError?.value)
const loading = computed(() => pending.value || auditPending?.value || packsPending?.value)
const manageReady = ref(false)
watch([loading, data, workspaceError], ([pending, skill, failure]) => {
  if (!pending && skill && !failure) manageReady.value = true
}, { immediate: true })
function retry() { return Promise.all([refresh(), refreshPacks?.(), refreshAudit?.()]) }
const installation = computed(() => audit.value?.skills.find(skill => skill.name === name.value))
const findings = computed(() => installation.value ? auditTargetIds(audit.value).filter(target => installationState(installation.value!, target).rank > 1) : [])
const availableIn = computed(() => {
  const row = audit.value?.skills.find(skill => skill.name === name.value)
  return row && audit.value?.install_targets ? installChips(row, auditTargetIds(audit.value)).filter(chip => !['missing', 'not_installed', 'linked'].includes(chip.state)) : null
})
const fallbackAgents = computed(() => (data.value?.installed_in || []).filter(id => !isLinkedTarget(installation.value, id) && (!audit.value?.install_targets || auditTargetIds(audit.value).includes(id))))
const memberships = computed(() => packs.value?.packs.filter(pack => pack.members.includes(name.value)) || [])
const installOpen = ref(!!props.manage)
const tagsOpen = ref(false)
const descriptionOpen = ref(false)
const descriptionDirty = ref(false)
const filesDirty = ref(false)
const dirty = computed(() => descriptionDirty.value || filesDirty.value)
function setDirty(area: 'description' | 'files', value: boolean) {
  if (area === 'description') descriptionDirty.value = value
  else filesDirty.value = value
  emit('dirty', dirty.value)
}
function confirmClose() { return confirmDiscard(dirty.value) }
defineExpose({ confirmClose })
onBeforeRouteLeave(() => confirmClose())
function beforeUnload(event: BeforeUnloadEvent) { if (dirty.value) { event.preventDefault(); event.returnValue = '' } }
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))
const action = useActionPlan(async () => { await saved() }, () => workspaceError.value)
watch(action.phase, phase => emit('busy', phase === 'executing'))
async function saved() { await Promise.all([refresh(), refreshNuxtData(['registry', 'harness-audit'])]) }
const counts = computed(() => data.value?.scan && 'summary' in data.value.scan ? data.value.scan.summary : null)
const levels = ['high', 'medium', 'low'] as const
const source = computed(() => skillSource({ name: props.name, origin: data.value?.origin, origin_url: data.value?.source_url || data.value?.origin_url }))
</script>
<template>
  <article class="reader" :class="{ 'reader--dialog': !standalone }">
    <UButton v-if="standalone" to="/" icon="i-lucide-arrow-left" color="neutral" variant="link" label="All skills" class="mb-5 -ml-2" />
    <WorkspaceLoadError v-if="workspaceError" :cause="workspaceError" :title="workspaceErrorDetail(workspaceError).code === 'skill-swapping' ? 'Skill is updating' : 'Unable to read this Skill'" :pending="loading" @retry="retry" />
    <LoadingSkeleton v-else-if="loading && (!data || (manage && !audit))" label="Loading Skill" shape="detail" />
    <template v-else-if="data">
      <div v-show="standalone || (!installOpen && action.phase.value === 'idle')">
      <div class="reader-heading">
        <div><h2>{{ data.name }}</h2><div class="reader-badges">
          <UBadge color="neutral" size="md">{{ sourceLayerLabel(data.layer) }}</UBadge>
          <UBadge color="neutral" size="md">{{ data.version }}</UBadge>
          <LifecycleBadge :lifecycle="data.lifecycle" :enabled="data.enabled" />
        </div></div>
        <WorkspaceActionTooltip v-if="data.lifecycle === 'active' && data.enabled === false" write v-slot="{ busy }"><UButton :disabled="busy" label="Turn on" @click="action.preview({ kind: 'activate', name: data.name })" /></WorkspaceActionTooltip>
        <WorkspaceActionTooltip v-else-if="data.lifecycle === 'active'" write v-slot="{ busy }"><UButton :disabled="busy" icon="i-lucide-layout-grid" label="Manage in agents" @click="installOpen = true" /></WorkspaceActionTooltip>
        <WorkspaceActionTooltip v-else-if="data.lifecycle === 'inbox' && canActivate(data)" write v-slot="{ busy }"><UButton :disabled="busy" label="Activate this Skill" @click="action.preview({ kind: 'activate', name: data.name })" /></WorkspaceActionTooltip>
        <WorkspaceActionTooltip v-else-if="data.lifecycle === 'inbox'" write v-slot="{ busy }"><UButton :disabled="busy" label="Activate its bundle" @click="action.preview({ kind: 'activateBatch', names: [data.name] })" /></WorkspaceActionTooltip>
      </div>
      <section class="reader-overview" aria-label="What it does">
        <h3>What it does</h3><dl class="meta">
          <dt>Name</dt><dd>{{ data.trigger_name || data.name }}</dd>
          <dt>Description</dt><dd><div class="flex items-start gap-2"><p>{{ data.description || 'Not recorded' }}</p><WorkspaceActionTooltip v-if="!descriptionOpen" write v-slot="{ busy }"><UButton :disabled="busy" aria-label="Edit Description" icon="i-lucide-pencil" color="neutral" variant="ghost" size="sm" @click="descriptionOpen = true" /></WorkspaceActionTooltip></div>
            <SkillTextEditor v-if="descriptionOpen" :name="name" :content="data.description || ''" description-only @busy="emit('busy', $event)" @dirty="setDirty('description', $event)" @close="descriptionOpen = false" @saved="saved" />
          </dd>
        </dl><p v-if="data.summary">{{ data.summary }}</p>
      </section>
      <dl class="meta reader-context">
        <dt>Declared author</dt><dd class="truncate">{{ data.declared_author }}</dd>
        <dt>Verified owner</dt><dd class="truncate">{{ data.source_owner }}</dd>
        <dt>Source</dt><dd><a v-if="source.href" :href="source.href" target="_blank" rel="noopener noreferrer">{{ source.label }}</a><span v-else>{{ source.label }}</span>
          <UTooltip v-if="data.upstream_path" :text="data.upstream_path"><UButton icon="i-lucide-info" color="neutral" variant="ghost" size="xs" aria-label="Upstream folder information" class="ml-1" /></UTooltip>
          <NuxtLink v-if="source.repository" :to="{ path: '/', query: { source: source.repository } }" class="block mt-2 underline">Find Skills from this Source</NuxtLink>
        </dd>
        <dt>Bundle</dt><dd>{{ bundleName(data) || 'None' }}</dd>
        <dt>Prefix</dt><dd class="truncate">{{ data.prefix }}</dd>
        <dt>Source date</dt><dd class="flex items-center gap-2"><time :datetime="data.changed_at || data.ingested_at">{{ sourceDate(data).date }}</time> <UBadge v-if="sourceDate(data).imported" color="neutral" variant="subtle" size="sm">imported</UBadge></dd>
        <dt>Available in</dt><dd class="flex flex-wrap gap-3"><template v-if="availableIn"><InstallStateLabel v-for="chip in availableIn" :key="chip.harness" :chip="chip" /></template><template v-else><AgentTargetLabel v-for="tool in fallbackAgents" :key="tool" :target="tool" /></template><StatusBadge v-if="!(availableIn || fallbackAgents).length">No agents yet</StatusBadge></dd>
        <dt>Area</dt><dd>{{ data.category || 'Not set' }}</dd>
        <dt>Tags</dt><dd class="flex flex-wrap items-center gap-2"><UBadge v-for="tag in data.labels || []" :key="tag" color="neutral" variant="outline">{{ tag }}</UBadge><span v-if="!data.labels?.length">None</span><WorkspaceActionTooltip write v-slot="{ busy }"><UButton :disabled="busy" aria-label="Edit tags" icon="i-lucide-pencil" color="neutral" variant="ghost" size="sm" @click="tagsOpen = true" /></WorkspaceActionTooltip></dd>
        <dt>In Packs</dt><dd><NuxtLink v-for="pack in memberships" :key="pack.name" :to="{ path: '/packs', query: { pack: pack.name } }" class="mr-3 underline">{{ pack.name }}</NuxtLink><span v-if="!memberships.length">None</span></dd>
      </dl>
      <section v-if="installation && findings.length" aria-label="Installation findings" class="reader-disclosure">
        <h3>Installation findings</h3>
        <div v-for="target in findings" :key="target" class="installation-finding">
          <AgentTargetLabel :target="target" />
          <UBadge :color="installationState(installation, target).color" :icon="installationState(installation, target).icon" :variant="installationState(installation, target).color === 'neutral' ? 'outline' : 'subtle'">{{ installationState(installation, target).label }}</UBadge>
          <p>{{ installationDescription(installation, target) }}</p>
          <UButton v-if="rowAction(installation, [target]) === 'Compare'" :to="`/audit/${name}?target=${target}`" label="Compare" color="neutral" variant="outline" size="sm" />
          <WorkspaceActionTooltip v-else-if="rowAction(installation, [target])" write v-slot="{ busy }"><UButton :disabled="busy" label="Manage in agents" color="neutral" variant="outline" size="sm" @click="installOpen = true" /></WorkspaceActionTooltip>
        </div>
      </section>
      <UCollapsible class="reader-disclosure" :unmount-on-hide="false">
        <UButton color="neutral" variant="ghost" trailing-icon="i-lucide-chevron-down">Files</UButton>
        <template #content><SkillBundleViewer :key="name" :name="name" :skill-md="data.skill_md || ''" @busy="emit('busy', $event)" @dirty="setDirty('files', $event)" @saved="saved" /></template>
      </UCollapsible>
      <UCollapsible class="reader-disclosure">
        <UButton color="neutral" variant="ghost" trailing-icon="i-lucide-chevron-down"><span>Security scan</span><template v-if="counts"><UBadge v-for="level in levels" :key="level" :color="severityColor(level)" size="sm">{{ counts[level] }} {{ level }}</UBadge></template></UButton>
        <template #content><SkillScanBlock :scan="data.scan" :name="data.name" /></template>
      </UCollapsible>
      <UCollapsible class="reader-disclosure">
        <UButton label="Source and provenance" color="neutral" variant="ghost" trailing-icon="i-lucide-chevron-down" />
        <template #content>
          <dl class="meta">
            <dt>Author</dt><dd>{{ data.author || 'Not recorded' }}</dd>
            <dt>Author handle</dt><dd>{{ data.author_handle || 'Not recorded' }}</dd>
            <dt>Last changed</dt><dd>{{ (data.updated || data.added)?.slice(0, 10) || 'Not recorded' }} by {{ data.updated_by || 'unknown (before v0.1)' }}<span v-if="data.updated_by?.startsWith('mcp:')"> (reported by the client)</span></dd>
            <dt>Source layer</dt><dd>{{ sourceLayerLabel(data.layer) }}</dd>
            <dt>Source type</dt><dd>{{ data.origin || 'Unknown' }}</dd>
            <dt>Publication</dt><dd>{{ data.publication || 'Unknown' }}</dd>
          </dl>
        </template>
      </UCollapsible>
      <div class="mt-6 flex flex-wrap gap-3">
        <WorkspaceActionTooltip v-if="data.lifecycle === 'active' && data.enabled !== false" write v-slot="{ busy }"><UButton :disabled="busy" color="error" variant="outline" icon="i-lucide-power-off" label="Turn off in all agents" @click="action.preview({ kind: 'deactivate', names: [data.name] })" /></WorkspaceActionTooltip>
        <WorkspaceActionTooltip write v-slot="{ busy }"><UButton :disabled="busy" color="error" variant="ghost" icon="i-lucide-trash-2" label="Remove from workspace" @click="action.preview({ kind: 'remove', names: [data.name] })" /></WorkspaceActionTooltip>
      </div>
      </div>
    </template>
    <TagEditorDialog v-if="tagsOpen && !workspaceError" v-model:open="tagsOpen" :names="[name]" @saved="refresh()" />
    <ManageAgentsDialog v-if="installOpen && manageReady" v-model:open="installOpen" :names="[name]" :workspace-error="workspaceError" :embedded="!standalone" @busy="emit('busy', $event)" @done="refresh()" />
    <ActionPlanDialog :action="action" :embedded="!standalone" @busy="emit('busy', $event)" @back="action.cancel()" />
  </article>
</template>
<style scoped>
.reader { max-width: 100%; min-width: 0; margin-inline: auto; }
/* The scroll container clips anything drawn outside its box; the inline padding keeps open/focus rings of the triggers visible. */
.reader--dialog { flex: 1; min-height: 0; overflow: auto; width: 100%; padding-inline: 4px; }
.reader-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.reader-heading h2 { font-size: 21px; line-height: 1.4; font-weight: 600; overflow-wrap: anywhere; }
.reader-badges { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.reader-badges :deep(span) { font-size: 14px; }
.reader-overview { margin-top: 24px; border: 1px solid var(--sb-line); border-radius: var(--sb-radius); background: var(--sb-surface); padding: 18px; }
.reader-overview h3 { font-weight: 600; }
.reader-disclosure { border-top: 1px solid var(--sb-line); padding: 14px 0; font-size: 13px; }
.installation-finding { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 12px; }
.meta { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 12px; margin: 16px 0; font-size: 14px; }
.meta dt { color: var(--sb-muted); }
.meta dd { min-width: 0; overflow-wrap: anywhere; }
.reader-context { margin-block: 24px; }
@media (max-width: 639px) { .reader-heading { flex-wrap: wrap; } .meta { grid-template-columns: minmax(0, 1fr); gap: 6px; } }
</style>
