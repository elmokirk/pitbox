<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useScanSeverity } from '../../composables/useScanSeverity'
import { filterFindings, hiddenFindingCounts } from '../../utils/scanFindings'
import { severityColor } from '../../utils/severity'
import { renderSkillInlineMarkdown } from '../../utils/skillMarkdown'
import type { SkillScan } from '#shared/types/pitbox'
const props = defineProps<{ scan?: SkillScan; name: string }>()
const report = computed(() => props.scan && 'summary' in props.scan ? props.scan : null)
const scanError = computed(() => props.scan && 'error' in props.scan ? props.scan.error : '')
const title = computed(() => {
  const s = report.value?.summary
  if (!s) return ''
  const rest = [s.medium && `${s.medium} medium`, s.low && `${s.low} low`].filter(Boolean).join(', ')
  return s.high ? `${s.high} high finding${s.high === 1 ? '' : 's'}` + (rest ? `, plus ${rest}` : '') : `${rest} finding${s.medium + s.low === 1 ? '' : 's'}`
})
const severity = useScanSeverity()
const expanded = ref(false)
watch(severity, () => { expanded.value = false })
const hidden = computed(() => report.value ? hiddenFindingCounts(report.value.summary, severity.value) : '')
const findings = computed(() => filterFindings(report.value?.findings || [], expanded.value ? 'all' : severity.value))
const groups = computed(() => {
  const result: Array<{ file: string; severity: string; findings: typeof findings.value }> = []
  for (const finding of findings.value) {
    let group = result.find(g => g.file === finding.file && g.severity === finding.severity)
    if (!group) { group = { file: finding.file, severity: finding.severity, findings: [] }; result.push(group) }
    group.findings.push(finding)
  }
  return result
})
const severityIcon = (level: string) => level === 'high' ? 'i-lucide-circle-alert' : level === 'medium' ? 'i-lucide-triangle-alert' : 'i-lucide-info'
</script>
<template>
  <div v-if="scan">
  <section v-if="scanError" class="scan" aria-label="Skill scan"><UBadge color="error" icon="i-lucide-circle-alert">Scan unavailable</UBadge><p>{{ scanError }}</p></section>
  <section v-else-if="report && (report.findings?.length || Object.values(report.summary).some(count => count > 0))" class="scan" :class="{ 'scan-high': report.summary.high }" aria-label="Skill scan">
    <p v-if="!report.findings?.length">Details unavailable</p>
    <strong>{{ name }}: {{ title }}</strong>
    <div class="flex flex-wrap gap-2 mt-2" aria-label="Finding summary" aria-live="polite"><template v-for="(count, level) in report.summary" :key="level"><UBadge v-if="count" :color="severityColor(level)" :icon="severityIcon(level)">{{ count }} {{ level }}</UBadge></template></div>
    <USelect v-model="severity" class="mt-3 w-48" :items="[{ label: 'High', value: 'high' }, { label: 'Medium and above', value: 'medium' }, { label: 'All', value: 'all' }]" aria-label="Scan severity" />
    <div v-if="hidden" class="mt-3 flex items-center gap-2"><span>{{ hidden }} {{ expanded ? 'additional findings' : 'hidden' }}</span><UButton color="neutral" variant="link" :aria-expanded="expanded" :label="expanded ? 'Hide' : 'Show'" @click="expanded = !expanded" /></div>
    <section v-for="group in groups" :key="`${group.severity}:${group.file}`" :aria-label="`${name}: ${group.file}, ${group.severity}`">
    <ul class="scan-findings">
      <li v-for="finding in group.findings" :key="`${finding.file}:${finding.line}:${finding.rule}`">
        <UBadge :color="severityColor(finding.severity)" :icon="severityIcon(finding.severity)">{{ finding.severity }}</UBadge>
        <p class="finding-location">{{ finding.severity }} · {{ finding.rule }} · {{ finding.file }}{{ finding.line > 0 ? `:${finding.line}` : '' }}</p>
        <p class="finding-message" :title="finding.message" v-html="renderSkillInlineMarkdown(finding.message || (finding as typeof finding & { excerpt?: string }).excerpt || '')" />
      </li>
    </ul></section>
    <p v-if="report.truncated">Showing the first {{ report.findings.length }} findings.</p>
    <p v-if="report.summary.high" class="scan-hint">Review before you activate. Strict mode blocks these: pitbox scan {{ name }} --strict</p>
  </section>
  <UBadge v-else-if="report" color="success" icon="i-lucide-circle-check" class="mt-3">Scan: no findings</UBadge>
  <p v-if="report" class="scan-hint">Ready means selectable. The scan checks known patterns only and is not a safety verdict.</p>
  </div>
</template>
<style scoped>
.scan { margin: 14px 0; padding: 16px; border: 1px solid var(--sb-line); border-radius: var(--sb-radius); font-size: 13px; }
.scan-high { border-color: var(--sb-danger); }
.scan-findings { margin: 10px 0 0; padding: 0; list-style: none; display: grid; gap: 10px; }
.finding-location, .finding-message { font-family: var(--sb-font-data); font-size: 13px; overflow-wrap: anywhere; }
.finding-message { color: var(--sb-ink); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.scan-hint { margin-top: 12px; }
</style>
