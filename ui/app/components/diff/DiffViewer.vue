<script setup lang="ts">
import type { CopyDiff } from '#shared/types/pitbox'
import { diffRows } from '../../utils/diffRows'
const props = defineProps<{ diff: CopyDiff; oldLabel?: string; newLabel?: string }>()
function friendlyLines(header: string) {
  const match = /\+(\d+)(?:,(\d+))?/.exec(header)
  return match ? `Lines ${match[1]}-${Number(match[1]) + Math.max(1, Number(match[2] || 1)) - 1}` : 'Changed lines'
}
const selected = ref('')
const files = computed(() => props.diff.files.slice(0, 512))
const current = computed(() => files.value.find(file => file.path === selected.value) || files.value.find(file => file.status !== 'same') || files.value[0])
const rows = computed(() => diffRows(current.value?.hunks || []))
</script>
<template>
  <section class="diff-viewer" aria-label="File differences">
    <p v-if="diff.truncated || diff.files.length > 512" role="status" class="sb-notice">Partial comparison. Some files were not inspected or listed.</p>
    <p v-if="diff.hunks_omitted" role="status" class="sb-notice">Hunks omitted because the output limit was reached. Review those files separately.</p>
    <div class="diff-layout">
      <nav aria-label="Diff files"><button v-for="file in files" :key="file.path" type="button" :aria-pressed="current?.path === file.path" @click="selected = file.path"><strong>{{ file.path }}</strong><span>{{ file.status }}{{ file.binary ? ' / Binary, content not shown' : '' }}</span><small v-if="file.line_endings_differ">Line endings differ only</small></button></nav>
      <div v-if="current" class="diff-content">
        <h3>{{ current.path }}</h3>
        <p v-if="current.line_endings_differ" class="text-muted">Line endings differ only. No content change.</p>
        <p v-if="current.binary">Binary file. Content is not shown.</p>
        <p v-if="current.note">{{ current.note }}</p>
        <p v-if="current.hunks_truncated || rows.truncated" role="status">Partial file diff. Additional lines are not shown.</p>
        <p v-if="!rows.lines.length && !current.binary && !current.note">{{ current.status === 'same' ? 'No content changes.' : 'No text hunks available.' }}</p>
        <div v-if="rows.lines.length" class="diff-scroll" tabindex="0" aria-label="Side-by-side diff">
          <table><thead><tr><th colspan="2">{{ oldLabel || 'Workspace' }}</th><th colspan="2">{{ newLabel || 'Compared copy' }}</th></tr></thead>
            <tbody><tr v-for="(row, index) in rows.lines" :key="index">
              <td v-if="row.context" colspan="4" class="diff-context" :title="row.context">{{ friendlyLines(row.context) }}</td>
              <template v-else><td class="line-number" :class="row.removed ? 'diff-removed' : ''">{{ row.oldNumber }}</td><td :class="row.removed ? 'diff-removed' : ''"><pre>{{ row.oldText }}</pre></td><td class="line-number" :class="row.added ? 'diff-added' : ''">{{ row.newNumber }}</td><td :class="row.added ? 'diff-added' : ''"><pre>{{ row.newText }}</pre></td></template>
            </tr></tbody>
          </table>
        </div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.diff-viewer { margin: 20px 0; min-width: 0; }
.diff-layout { display: grid; grid-template-columns: minmax(140px, 220px) minmax(0, 1fr); border: 1px solid var(--sb-line); }
nav { max-height: 520px; overflow: auto; border-right: 1px solid var(--sb-line); }
nav button { display: grid; text-align: left; padding: 12px; gap: 4px; width: 100%; overflow-wrap: anywhere; font-size: 12px; border-bottom: 1px solid var(--sb-line); cursor: pointer; }
nav button[aria-pressed="true"] { background: var(--sb-surface); box-shadow: inset 3px 0 var(--sb-signal); }
nav small { color: var(--sb-muted); }
.diff-content { min-width: 0; padding: 12px; }
h3 { overflow-wrap: anywhere; margin-bottom: 12px; }
.diff-scroll { overflow: auto; max-height: 520px; }
table { border-collapse: collapse; width: 100%; font-family: var(--sb-font-data); font-size: 12px; }
th, td { border: 1px solid var(--sb-line); padding: 4px 8px; vertical-align: top; }
th { text-align: left; }
pre { white-space: pre; margin: 0; min-width: 160px; }
.line-number { color: var(--sb-muted); width: 2.5rem; text-align: right; user-select: none; }
.diff-removed { background: color-mix(in srgb, var(--sb-danger) 16%, var(--sb-canvas)); }
.diff-added { background: color-mix(in srgb, #16803d 17%, var(--sb-canvas)); }
.diff-context { color: var(--sb-muted); background: var(--sb-surface); }
@media (max-width: 640px) { .diff-layout { grid-template-columns: 1fr; } nav { max-height: 160px; border-right: 0; } }
</style>
