<script setup lang="ts">
import { computed, watch } from 'vue'
import type { RegistrySkill, UpdateCheckRow } from '#shared/types/pitbox'
import { useActionPlan } from '../../composables/useActionPlan'
import { useUpdateCheck } from '../../composables/useUpdateCheck'
import { severityColor } from '../../utils/severity'
import { useCopy } from '../../composables/view/useCopy'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import LoadingSpinner from '../LoadingSpinner.vue'
import SkillScanBlock from './SkillScanBlock.vue'
import { uniqueWarnings, unlistedReceiptErrors } from '#shared/actionError'
import ActionErrorDetails from '../actions/ActionErrorDetails.vue'
import BatchReceiptItems from '../actions/BatchReceiptItems.vue'
import { actionSummary, resultTitles } from '../../utils/view/actionSummary'
import ActionPlanDialog from '../actions/ActionPlanDialog.vue'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'

import OperationProgress from '../actions/OperationProgress.vue'
import { useOperations } from '../../composables/useOperations'

const { current } = useOperations()
const props = defineProps<{ skills: RegistrySkill[]; workspaceError?: unknown }>()
const open = defineModel<boolean>('open', { default: true })
const check = useUpdateCheck()
const { copied, copyError, copy } = useCopy('Clipboard unavailable. Select and copy the update command.')
const action = useActionPlan(async () => {
  const updated = new Set(action.receipt.value?.actions.filter(row => (row as { result?: string }).result === 'updated').map(row => (row as { target: string }).target))
  if (check.last.value) check.last.value = { ...check.last.value, plan: check.last.value.plan.filter(row => !updated.has((row as UpdateCheckRow).target)) }
  await refreshNuxtData(['registry', 'harness-audit'])
}, () => props.workspaceError)
const origins = computed(() => props.skills.filter(skill => ['active', 'inbox'].includes(skill.lifecycle || '') && skill.origin_url?.includes('github.com')))
const summary = computed(() => action.receipt.value ? actionSummary([action.receipt.value], 'updateAll') : null)
const phase = computed(() => action.phase.value)
const busy = computed(() => phase.value === 'previewing' || phase.value === 'executing')
const plan = computed(() => action.plan.value)
const rows = computed(() => ((plan.value?.plan || []) as UpdateCheckRow[]).filter(row => row.type !== 'projection'))
const changed = computed(() => rows.value.filter(row => row.changed).length)
const plannedCopies = computed(() => rows.value.reduce((count, row) => count + (row.resync_backups?.length ?? 0), 0))
const high = computed(() => plan.value?.update?.errors.some(error => error.code === 'scan-high') ||
  rows.value.some(row => row.scan && 'summary' in row.scan && row.scan.summary.high > 0))
const blocked = computed(() => !!plan.value?.blocked || high.value)
const sourceItems = computed(() => (plan.value?.items || []).filter(item => (item as { status?: string } | null)?.status !== 'succeeded'))
const sourceErrors = computed(() => unlistedReceiptErrors({ actions: [], warnings: [], data: { items: sourceItems.value }, errors: plan.value?.update?.errors || [] }) as Array<{ skill?: string; source?: string; code?: string; message: string; hint?: string }>)
const warnings = computed(() => uniqueWarnings(plan.value?.warnings.filter(warning => !['scan-finding', 'clone-failed'].includes((warning as { type?: string }).type || '')) || []))
const blockedReason = computed(() => high.value || plan.value?.update?.errors.some(error => error.code === 'scan-high')
  ? 'Resolve the security scan findings before updating this batch.'
  : 'Resolve the source check errors before updating this batch.')
const allCurrent = computed(() => plan.value?.update && plan.value.update.total > 0 && plan.value.update.checked === plan.value.update.total && !changed.value && !blocked.value && !sourceItems.value.length && !sourceErrors.value.length && !plan.value.warnings.length)
watch(plan, value => { if (value?.update) check.last.value = value }, { immediate: true })
function start() { if (!busy.value && origins.value.length) void action.preview({ kind: 'updateAll' }) }
function apply() { if (!blocked.value && changed.value) void action.execute() }
function close() { action.cancel(); open.value = false }
</script>
<template>
  <UModal v-model:open="open" :title="action.receipt.value ? resultTitles.updateAll : 'Update Skills from their sources'" :description="action.receipt.value ? undefined : 'Check sources, review changes, then approve the matching plan.'" :ui="{ content: 'sm:max-w-5xl' }">
    <template #body>
      <ActionPlanDialog v-if="action.receipt.value" :action="action" embedded footer-in-parent />
      <template v-else>
        <p v-if="!origins.length && !plan">Only Skills ingested from GitHub can be updated. Add a Skill from a GitHub Source first.</p>
        <p v-else-if="phase === 'idle'">Checks the source repositories of {{ origins.length }} Skills with a recorded Source. Needs network; nothing is written.</p>
        <p v-if="phase === 'previewing'" role="status" class="flex items-center gap-2"><LoadingSpinner /> Checking {{ origins.length }} sources... This can take a minute.</p>
        <template v-if="phase === 'executing'">
          <OperationProgress v-if="current?.kind === 'update --all'" :operation="current" />
          <p v-else role="status" class="flex items-center gap-2"><LoadingSpinner /> Updating Skills and re-syncing installed copies.</p>
        </template>
        <ActionErrorDetails v-if="action.workspaceFailure.value" show-item :error="{ ...action.workspaceFailure.value, source: 'Workspace' }" />
        <UAlert v-else-if="action.error.value" color="error" title="Update needs attention" :description="action.error.value" />
        <template v-if="plan">
          <p v-if="plan.update?.total === 0">No GitHub-sourced Active or Off Skills to update.</p>
          <UBadge v-else-if="allCurrent" color="success">All {{ plan.update?.total }} Skills match their sources</UBadge>
          <p v-if="plan.update" class="mt-3">{{ changed }} updates ready. {{ rows.length - changed }} unchanged. {{ plan.update.inbox_excluded ?? 0 }} Inbox Skills not included. {{ plannedCopies }} installed copies to refresh.</p>
          <template v-if="blocked && plan.update?.total">
            <UBadge color="error">Batch blocked</UBadge>
            <p class="mt-3">Nothing can be updated until the reported problems are resolved. Other checked sources remain available for review below.</p>
          </template>
          <div v-if="high" class="sb-notice mt-3">
            <p>High scan findings block the entire batch. Review them in the CLI; this UI has no override.</p>
            <pre class="sb-code">pitbox update --all --check --json
pitbox update --all --check --json --allow-findings "&lt;reason&gt;"
pitbox update --all --yes --expect PLAN_REF --json --allow-findings "&lt;reason&gt;"</pre>
            <p>Use the reference from the reviewed check with the same reason.</p>
          </div>
          <BatchReceiptItems :items="sourceItems" />
          <section v-for="(error, i) in sourceErrors" :key="i" class="sb-notice mt-3">
            <h3>{{ error.code === 'scan-high' ? 'Blocked by security scan' : 'Source check failed' }}</h3>
            <ActionErrorDetails show-item :error="{ ...error, code: error.code || 'request-failed', hint: error.hint || 'Check repository access, then check for updates again.' }" />
          </section>
          <p v-for="(warning, i) in warnings" :key="`warning-${i}`" class="sb-notice mt-3">{{ (warning as { message?: string }).message || warning }}</p>
          <div v-if="rows.length" class="overflow-x-auto mt-3">
            <table class="sb-table" aria-label="Upstream update review">
              <thead><tr><th scope="col">Skill</th><th scope="col">Current version</th><th scope="col">Files added / changed / removed</th><th scope="col">Scan result</th><th scope="col">Installed copies</th></tr></thead>
              <tbody><tr v-for="row in rows" :key="row.target">
                <td>{{ row.target }}<UBadge v-if="row.changed" color="warning" class="ml-2">Update available</UBadge></td>
                <td>{{ row.from_version || '-' }}</td>
                <td>+{{ row.added_files || 0 }} / ~{{ row.changed_files || 0 }} / -{{ row.removed_files || 0 }}</td>
                <td>
                  <template v-if="row.scan && 'summary' in row.scan">
                    <UBadge v-if="!Object.values(row.scan.summary).some(Boolean)" color="success">No findings</UBadge>
                    <div v-else class="flex flex-wrap gap-2"><template v-for="(count, level) in row.scan.summary" :key="level"><UBadge v-if="count" :color="severityColor(level)">{{ count }} {{ level }}</UBadge></template></div>
                  </template>
                  <UBadge v-else color="neutral">Scan unavailable</UBadge>
                </td>
                <td>
                  <p v-if="row.resync_backups?.length">Back up and reinstall:</p>
                  <div v-for="(copy, index) in row.resync_backups || []" :key="index" class="mt-2">
                    <AgentTargetLabel :target="copy.target" :path="copy.backup_dir || undefined" />
                    <p v-if="!copy.backup_dir" class="text-xs text-muted">Linked copy: no backup</p>
                  </div>
                  <span v-if="!row.resync_backups?.length">No installed copies to back up</span>
                </td>
              </tr></tbody>
            </table>
          </div>
          <section v-for="row in rows.filter(item => item.scan && 'summary' in item.scan && item.scan.findings.length)" :key="row.target" class="mt-3">
            <h3>{{ row.target }}: source findings</h3>
            <SkillScanBlock :scan="row.scan" :name="row.target" />
            <div v-if="row.scan && 'summary' in row.scan && row.scan.summary.high" class="mt-3">
              <p class="text-sm">Review the findings first. Review this Skill in the terminal (preview only); high findings block the batch. The --allow-findings override is available only for a reviewed batch.</p>
              <div class="sb-action-row">
                <code class="sb-code break-all">pitbox update {{ row.target }}</code>
                <UButton color="neutral" variant="outline" size="sm" :label="copied === row.target ? 'Copied' : `Copy update command for ${row.target}`" icon="i-lucide-clipboard-copy" @click="copy(`pitbox update ${row.target}`, row.target)" />
              </div>
            </div>
          </section>
          <p v-if="copyError" role="alert" class="mt-3">{{ copyError }}</p>
          <p v-if="changed" class="sb-notice mt-3">Updates Active and Off Skills with reviewed changes and refreshes installed copies of Active Skills.</p>
        </template>
      </template>
    </template>
    <template #footer>
      <div class="sb-action-row w-full">
        <UBadge v-if="summary" role="status" :color="summary.color" class="mr-auto">{{ summary.text }}</UBadge>
        <UButton label="Close" color="neutral" variant="outline" @click="close" />
        <WorkspaceActionTooltip v-if="!action.receipt.value && origins.length" :blocked="!!workspaceError" write v-slot="{ busy: operationBusy }">
          <UButton :label="plan ? 'Check again' : 'Check sources'" color="neutral" variant="outline" :disabled="operationBusy || busy || !!workspaceError" @click="start" />
        </WorkspaceActionTooltip>
        <WorkspaceActionTooltip v-if="phase === 'ready' && changed" :blocked="!!workspaceError" write v-slot="{ busy: operationBusy }">
          <UButton label="Update &amp; install Active" :disabled="operationBusy || blocked || busy || !!workspaceError" :color="blocked ? 'neutral' : 'primary'" @click="apply" />
        </WorkspaceActionTooltip>
        <p v-if="phase === 'ready' && changed && blocked" role="status" class="text-sm text-muted">{{ blockedReason }}</p>
      </div>
    </template>
  </UModal>
</template>
