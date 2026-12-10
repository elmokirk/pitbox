<script setup lang="ts">
import WorkspaceActionTooltip from '../../components/actions/WorkspaceActionTooltip.vue'
import LoadingSkeleton from '../../components/LoadingSkeleton.vue'
import type { AuditResponse, CopyDiff } from '#shared/types/pitbox'
import { isSkillName } from '#shared/constants'
import DiffViewer from '../../components/diff/DiffViewer.vue'
import ResolveHeader from '../../components/installations/ResolveHeader.vue'
import ActionPlanDialog from '../../components/actions/ActionPlanDialog.vue'
import WorkspaceLoadError from '../../components/actions/WorkspaceLoadError.vue'
import AgentTargetSelect from '../../components/brand/AgentTargetSelect.vue'
import { brandFor } from '../../utils/agentBrands'
import { installationState, installationDescription } from '../../utils/installationHealth'
const route = useRoute()
const name = String(route.params.name || '')
if (!isSkillName(name)) throw createError({ statusCode: 400, statusMessage: 'Invalid Skill name' })
const { data: audit, pending: checking, error: auditError, refresh } = useLazyFetch<AuditResponse>('/api/harness-audit', { query: { name } })
useHead({ title: `${name} · Pitbox` })
const auditMessage = computed(() => {
  const payload = auditError.value?.data as { data?: { errors?: { message?: unknown }[] } } | undefined
  const message = payload?.data?.errors?.[0]?.message
  return typeof message === 'string' ? message : ''
})
const invalidWorkspace = computed(() => auditMessage.value.startsWith('Invalid workspace Skill'))
const row = computed(() => audit.value?.skills.find(skill => skill.name === name))
const copies = computed(() => row.value?.copies || row.value?.realpaths?.map(path => ({ path, tool: 'Installed copy' })) || [])
const copyOptions = computed(() => copies.value.map(copy => ({ value: copy.path, label: copyLabel(copy.path, copy.tool) })))
const normalizePath = (value: string) => value.replaceAll('\\', '/').replace(/\/$/, '')
function targetForCopy(location: string) {
  return audit.value?.install_targets?.find(target => normalizePath(location) === `${normalizePath(target.destination)}/${name}`)
}
function copyLabel(location: string, tool: string) {
  if (/\/\.codex\/skills\//.test(normalizePath(location))) return 'Codex (legacy folder)'
  return brandFor(targetForCopy(location)?.id || tool).label
}
const selected = ref('')
watch(copies, value => {
  if (!value.some(copy => copy.path === selected.value)) selected.value = value.find(copy => !!route.query.target && targetForCopy(copy.path)?.id === route.query.target)?.path || value.find(copy => targetForCopy(copy.path))?.path || value[0]?.path || ''
}, { immediate: true })
const base = ref('no-base')
const query = computed(() => ({ name, path: selected.value, ...(base.value !== 'no-base' ? { base: base.value } : {}) }))
const { data: diff, pending, error, refresh: refreshDiff } = useLazyFetch<CopyDiff>('/api/diff', { query, immediate: false, watch: false })
watch(query, value => { if (value.path) void refreshDiff() }, { immediate: true })
const target = computed(() => targetForCopy(selected.value)?.id)
const action = useActionPlan(async () => { await refresh(); await refreshDiff(); await refreshNuxtData('registry') }, () => auditError.value || error.value)
</script>
<template>
  <section class="resolve">
    <h1>{{ name }}</h1>
    <NuxtLink to="/audit">Back to Installations</NuxtLink>
    <div v-if="checking"><p>Checking installed copies...</p><LoadingSkeleton label="Checking installed copies" shape="files" :rows="6" /></div>
    <div v-else-if="invalidWorkspace" role="alert"><UBadge color="error" icon="i-lucide-circle-x">Invalid workspace Skill</UBadge><p>{{ auditMessage }}</p></div>
    <WorkspaceLoadError v-else-if="auditError" :cause="auditError" title="Installed copies unavailable" @retry="refresh()" />
    <p v-else-if="!row">Skill is not in the current audit. Refresh Installations to inspect its locations.</p>
    <template v-else>
      <template v-if="target"><UBadge :color="installationState(row, target).color" :icon="installationState(row, target).icon">{{ installationState(row, target).label }}</UBadge><p>{{ installationDescription(row, target) }}</p></template>
      <UFormField label="Installed copy to review"><AgentTargetSelect v-model="selected" :items="copyOptions" aria-label="Installed copy to review" /></UFormField>
      <UFormField v-if="!row.registry?.lifecycle && copies.length > 1" label="Compare against"><AgentTargetSelect v-model="base" :items="[{ value: 'no-base', label: 'No workspace copy yet' }, ...copyOptions.filter(copy => copy.value !== selected)]" aria-label="Compare against" /></UFormField>
      <LoadingSkeleton v-if="pending" label="Comparing copies" shape="files" :rows="6" />
      <WorkspaceLoadError v-if="error && !pending" :cause="error" title="Comparison unavailable" @retry="refreshDiff()" />
      <template v-if="diff && !pending && !error">
        <ResolveHeader hide-title :diff="diff" :locations="copies.map(copy => ({ ...copy, tool: copyLabel(copy.path, copy.tool) }))" :ungoverned="!row.registry?.lifecycle" />
        <DiffViewer :diff="diff" :old-label="!row.registry?.lifecycle ? base !== 'no-base' ? 'Base installed copy' : 'No workspace copy' : 'Workspace'" />
        <div class="resolve-actions">
          <WorkspaceActionTooltip write v-if="row.registry?.lifecycle" v-slot="{ busy: operationBusy }"><UButton label="Install workspace version" :disabled="operationBusy || !target" @click="action.preview({ kind: 'replaceDivergent', name, target: target! })" /></WorkspaceActionTooltip>
          <WorkspaceActionTooltip write v-if="row.registry?.lifecycle" v-slot="{ busy: operationBusy }"><UButton :disabled="operationBusy" label="Keep this installed version" @click="action.preview({ kind: 'keepInstalled', name, path: selected })" /></WorkspaceActionTooltip>
          <WorkspaceActionTooltip write v-else v-slot="{ busy: operationBusy }"><UButton :disabled="operationBusy" label="Bring this copy into the workspace" @click="action.preview({ kind: 'adopt', name, path: selected })" /></WorkspaceActionTooltip>
          <UButton to="/audit" label="Decide later" color="neutral" variant="outline" />
          <WorkspaceActionTooltip v-if="row.registry?.lifecycle" write v-slot="{ busy }"><UButton :to="busy ? undefined : `/skills/${name}?manage=1`" :disabled="busy" label="Remove through Manage in agents" color="neutral" variant="outline" /></WorkspaceActionTooltip>
        </div>
        <p v-if="row.registry?.lifecycle" class="text-sm text-muted">Keeping the workspace version previews a replacement and its backup folder before confirmation. Keeping this installed version previews a workspace update, version bump and scan. Skill status stays unchanged; installed copies are left for a separate installation plan.</p>
        <p v-if="row.registry?.lifecycle && !target" class="text-sm text-muted">This copy is outside the supported install target folders. Replacement is unavailable.</p>
      </template>
    </template>
    <ActionPlanDialog :action="action" />
  </section>
</template>
<style scoped>
.resolve { display: grid; gap: 20px; min-width: 0; }
label { display: grid; gap: 6px; font-size: 14px; }
label, .resolve > * { min-width: 0; }
select { width: 100%; min-width: 0; padding: 10px; background: var(--sb-surface); border: 1px solid var(--sb-line); border-radius: var(--sb-radius); max-width: 100%; }
.resolve-actions { display: flex; flex-wrap: wrap; gap: 12px; }
</style>
