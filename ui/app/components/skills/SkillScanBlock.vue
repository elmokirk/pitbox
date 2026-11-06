<script setup lang="ts">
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
const order = { high: 0, medium: 1, low: 2 }
const findings = computed(() => [...(report.value?.findings || [])].sort((a, b) => order[a.severity] - order[b.severity]))
</script>
<template>
  <section v-if="scanError" class="scan" aria-label="Skill scan"><strong>Scan unavailable</strong><p>{{ scanError }}</p></section>
  <section v-else-if="report?.findings.length" class="scan" :class="{ 'scan-high': report.summary.high }" aria-label="Skill scan">
    <strong>{{ title }}</strong>
    <div class="flex flex-wrap gap-2 mt-2" aria-label="Finding summary"><template v-for="(count, level) in report.summary" :key="level"><UBadge v-if="count" :color="severityColor(level)">{{ count }} {{ level }}</UBadge></template></div>
    <ul class="scan-findings">
      <li v-for="finding in findings" :key="`${finding.file}:${finding.line}:${finding.rule}`">
        <UBadge :color="severityColor(finding.severity)">{{ finding.severity }}</UBadge>
        <p class="finding-location">{{ finding.severity }} · {{ finding.rule }} · {{ finding.file }}{{ finding.line > 0 ? `:${finding.line}` : '' }}</p>
        <p class="finding-message" v-html="renderSkillInlineMarkdown(finding.message || (finding as typeof finding & { excerpt?: string }).excerpt || '')" />
      </li>
    </ul>
    <p v-if="report.truncated">Showing the first {{ report.findings.length }} findings.</p>
    <p v-if="report.summary.high" class="scan-hint">Review before you activate. Strict mode blocks these: pitbox scan {{ name }} --strict</p>
  </section>
  <p v-else-if="report" class="scan-clean">Scan: no findings</p>
</template>
<style scoped>
.scan { margin: 14px 0; padding: 16px; border: 1px solid var(--sb-line); border-radius: var(--sb-radius); font-size: 13px; }
.scan-high { color: var(--sb-danger); background: color-mix(in srgb, var(--sb-danger) 6%, var(--sb-surface)); border-color: var(--sb-danger); }
.scan-findings { margin: 10px 0 0; padding: 0; list-style: none; display: grid; gap: 10px; }
.finding-location, .finding-message { font-family: var(--sb-font-data); font-size: 13px; overflow-wrap: anywhere; }
.finding-message { color: var(--sb-ink); }
.scan-hint { margin-top: 12px; }
.scan-clean { margin-top: 14px; color: var(--sb-muted); font-size: 13px; }
</style>
