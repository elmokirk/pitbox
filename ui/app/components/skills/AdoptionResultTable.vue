<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ActionPreview, ActionReceipt } from '#shared/types/pitbox'
import { adoptionRows, findingReason } from '../../utils/adoptionResults'
import ImportStatusBadge from './ImportStatusBadge.vue'
import { unlistedReceiptErrors } from '#shared/actionError'
import BatchReceiptItems from '../actions/BatchReceiptItems.vue'
import ActionErrorDetails from '../actions/ActionErrorDetails.vue'

const props = defineProps<{
  plan?: ActionPreview | null
  receipt?: ActionReceipt | null
  outcomeUnknown?: boolean
  allowExclusion?: boolean
  busy?: boolean
  excluded?: string[]
}>()
const emit = defineEmits<{ exclude: [name: string] }>()
const expanded = ref(false)
const selectedSkill = ref('*')
const severity = ref('all')
const receiptStatus = ref('all')
const limit = ref(30)
const findingPageSize = 50
const findingLimits = ref<Record<string, number>>({})
const levels = ['high', 'medium', 'low']
const acceptsHigh = computed(() => props.plan?.intent?.kind === 'adoptSelected' && !!props.plan.intent.acceptFindings)
const selected = computed(() => adoptionRows(props.plan?.plan || [], [], false, acceptsHigh.value))
const totals = computed(() => levels.map(level => ({
  level,
  label: level[0]!.toUpperCase() + level.slice(1),
  count: selected.value.reduce((count, row) => count + (row.summary[level] || 0), 0),
})))
const receiptErrors = computed(() => (props.receipt ? unlistedReceiptErrors(props.receipt) : []).map(value => {
  const error = value as Partial<{ skill: string; source: string; message: string; hint: string; code: string }> | null
  return {
    skill: error?.skill, source: error?.source,
    message: error?.message || 'The import could not complete.',
    hint: error?.hint || 'Reload the catalog and review the affected Skills.',
    code: error?.code || 'request-failed',
  }
}))
const failedItems = computed(() => {
  const items = props.receipt?.data?.items
  return Array.isArray(items) ? items.filter(item => item.error && item.status !== 'skipped') : []
})
const rows = computed(() => {
  const skipped = (props.receipt?.data?.skipped ?? props.plan?.adoption?.skipped ?? []) as Array<{ name: string; reason: string }>
  const source = props.receipt?.actions || props.plan?.plan || []
  const reviewed = new Set(props.excluded || [])
  const visibleSkipped = skipped.filter(row => !props.excluded || row.reason !== 'not-selected' || reviewed.has(row.name))
  const items = props.receipt?.data?.items
  const notRun = Array.isArray(items) ? items.flatMap(item => item.error?.code === 'not-run' ? [{ name: item.skill, reason: 'not-run' }] : []) : []
  const result = adoptionRows(source, [...visibleSkipped, ...notRun], !!props.receipt, acceptsHigh.value)
  const indexed = new Map(result.map(row => [row.name, row]))
  if (props.receipt || props.outcomeUnknown) {
    for (const pending of selected.value) {
      const existing = indexed.get(pending.name)
      if (existing && !props.outcomeUnknown) continue
      const unknown = { ...pending, status: 'Outcome unknown', reason: 'Check Skills before starting another review.' }
      if (existing) Object.assign(existing, unknown)
      else result.push(unknown)
    }
  }
  const receiptRank = (row: typeof result[number]) => row.status === 'Blocked' ? 0 : row.acceptedHigh ? 1 : 2
  result.sort((left, right) => props.receipt
    ? receiptRank(left) - receiptRank(right)
    : (right.summary.high || 0) - (left.summary.high || 0))
  return result
})
const receiptCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const row of rows.value) counts.set(row.status, (counts.get(row.status) || 0) + 1)
  return [...counts].map(([status, count]) => ({ status, count }))
})
const acceptedHighCount = computed(() => rows.value.filter(row => row.acceptedHigh).length)
const visible = computed(() => rows.value.filter(row => {
  if (props.receipt) return receiptStatus.value === 'all' || receiptStatus.value === row.status
    || receiptStatus.value === 'accepted-high' && row.acceptedHigh
  if (!expanded.value) return true
  return (selectedSkill.value === '*' || row.name === selectedSkill.value)
    && (severity.value === 'all' || !!row.summary[severity.value])
}))
watch([selectedSkill, severity, expanded, receiptStatus], () => {
  limit.value = 30
  findingLimits.value = {}
})
const findingPages = computed(() => new Map(visible.value.slice(0, limit.value).map(row => {
  const findings = levels.filter(level => severity.value === 'all' || severity.value === level)
    .flatMap(level => row.findings.filter(finding => finding.severity === level))
  let remaining = findingLimits.value[row.name] || findingPageSize
  const omitted: Record<string, number> = {}
  const page = findings.flatMap(finding => {
    const locations = finding.locations.slice(0, remaining)
    remaining -= locations.length
    const count = finding.locations.length
    omitted[finding.severity] = (omitted[finding.severity] || 0) + count - locations.length
    if (!locations.length) return []
    const fileCount = new Set(finding.locations.map((location: { file: string }) => location.file)).size
    return [{ ...finding, locations, count, fileCount }]
  })
  const more = totals.value.flatMap(({ level, label }) => {
    const count = omitted[level]
    return count ? [`+${count} more ${label} ${count === 1 ? 'finding' : 'findings'}`] : []
  }).join(', ')
  return [row.name, { findings: page, more }]
})))
function showMoreFindings(name: string) {
  findingLimits.value[name] = (findingLimits.value[name] || findingPageSize) + findingPageSize
}
</script>

<template>
  <section aria-label="Import results" class="grid gap-3">
    <div v-if="receipt" class="flex flex-wrap items-center gap-2">
      <div role="status" aria-label="Import totals" class="flex flex-wrap gap-2">
        <UBadge v-for="{ status, count } in receiptCounts" :key="status" :color="status === 'Added to Inbox' ? 'success' : status === 'Blocked' ? 'error' : 'neutral'">{{ count }} {{ status === 'Added to Inbox' ? 'added' : status.toLowerCase() }}</UBadge>
        <UBadge v-if="acceptedHighCount" color="warning">{{ acceptedHighCount }} with accepted High findings</UBadge>
      </div>
      <USelect v-model="receiptStatus" aria-label="Filter results by status" :items="[
        { label: 'All results', value: 'all' },
        ...receiptCounts.map(({ status }) => ({ label: status, value: status })),
        ...(acceptedHighCount ? [{ label: 'Accepted High findings', value: 'accepted-high' }] : []),
      ]" />
    </div>
    <UButton v-if="outcomeUnknown" to="/" label="Check Skills" variant="link" class="justify-self-start" />
    <div v-if="!receipt && !outcomeUnknown" class="flex flex-wrap items-center gap-2">
      <div aria-label="Finding totals" role="status" class="flex flex-wrap gap-2">
        <ImportStatusBadge v-for="{ level, label, count } in totals" :key="level" :status="`${label} ${count}`" />
      </div>
      <UButton v-if="totals.some(total => total.count)" variant="outline" size="sm"
        :label="expanded ? 'Hide findings' : 'Review findings'" :aria-expanded="expanded" @click="expanded = !expanded" />
    </div>
    <div v-if="expanded && !receipt" class="flex flex-wrap gap-2">
      <USelect v-model="selectedSkill" aria-label="Filter by Skill"
        :items="[{ label: 'All Skills', value: '*' }, ...selected.map(row => ({ label: row.name, value: row.name }))]" />
      <USelect v-model="severity" aria-label="Filter by severity"
        :items="[{ label: 'All severities', value: 'all' }, ...totals.map(({ level, label }) => ({ label, value: level }))]" />
    </div>
    <UAlert v-if="plan?.blocked" color="error" variant="subtle" title="Import needs review"
      description="Leave out the affected Skills, then review the selection again." />
    <BatchReceiptItems v-if="failedItems.length" :items="failedItems" />
    <ActionErrorDetails v-for="(error, index) in receiptErrors" :key="index" :error="error" show-item />
    <p v-if="!visible.length && expanded && !receipt" role="status">No findings match these filters. Choose another Skill or severity.</p>
    <table v-if="visible.length" class="w-full">
      <thead>
        <tr><th scope="col">Skill</th><th scope="col">Status</th><th v-if="expanded && !receipt" scope="col">Findings</th><th v-if="allowExclusion" scope="col">Action</th></tr>
      </thead>
      <tbody>
        <tr v-for="row in visible.slice(0, limit)" :key="row.name">
          <th scope="row">{{ row.name }}</th>
          <td>
            <ImportStatusBadge :status="row.status" />
            <UBadge v-if="row.acceptedHigh" color="warning" class="ml-2">Accepted High findings</UBadge>
            <p v-if="['Left out', 'Outcome unknown', 'Blocked', 'Not added'].includes(row.status)" class="mt-1 text-sm text-muted">{{ row.reason }}</p>
          </td>
          <td v-if="expanded && !receipt">
            <UButton v-if="findingPages.get(row.name)?.more" variant="link" size="sm" class="mb-2"
              :label="findingPages.get(row.name)?.more" @click="showMoreFindings(row.name)" />
            <ul v-if="findingPages.get(row.name)?.findings.length" class="grid gap-3">
              <li v-for="(finding, index) in findingPages.get(row.name)?.findings" :key="index" class="flex flex-wrap items-center gap-2"
                :title="finding.count === 1 ? `${finding.file}:${finding.line}` : undefined">
                <ImportStatusBadge :status="finding.severity[0].toUpperCase() + finding.severity.slice(1)" />
                <span>{{ findingReason(finding) }}{{ finding.count > 1 ? ` ×${finding.count}` : '' }}</span><span v-if="finding.member" class="text-muted">{{ finding.member }}</span>
                <span v-if="finding.message" class="basis-full break-words font-mono text-xs text-muted">{{ finding.message }}</span>
                <details v-if="finding.count > 1" class="basis-full text-sm">
                  <summary class="w-fit cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2">
                    Found in {{ finding.fileCount }} {{ finding.fileCount === 1 ? 'file' : 'files' }}
                  </summary>
                  <ul class="mt-1 list-disc pl-5 font-mono text-xs text-muted">
                    <li v-for="(location, locationIndex) in finding.locations" :key="locationIndex">
                      {{ location.file }}:{{ location.line }}
                    </li>
                  </ul>
                </details>
              </li>
            </ul>
            <span v-else class="text-muted">No matching findings</span>
          </td>
          <td v-if="allowExclusion">
            <UButton v-if="['Will be added', 'High findings', 'Blocked'].includes(row.status)" variant="ghost" size="sm" label="Leave out"
              :aria-label="`Leave out ${row.name}`" :disabled="busy" @click="emit('exclude', row.name)" />
          </td>
        </tr>
      </tbody>
    </table>
    <UButton v-if="visible.length > limit" label="Show more Skills" variant="outline" class="justify-self-start" @click="limit += 30" />
  </section>
</template>

<style scoped>
th, td {
  text-align: left;
  padding: 8px;
  vertical-align: top;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--sb-line);
}
</style>
