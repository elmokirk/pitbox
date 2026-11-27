<script setup lang="ts">
import { useImportPage } from "../../composables/useImportPage";
import ImportCatalogTable from "../../components/skills/ImportCatalogTable.vue";
import ImportConflictPanel from "../../components/skills/ImportConflictPanel.vue";
import ImportStatusBadge from "../../components/skills/ImportStatusBadge.vue";
import AdoptionResultTable from "../../components/skills/AdoptionResultTable.vue";
import { computed } from 'vue'
import { findingReason } from '../../utils/adoptionResults'
import ActionErrorDetails from '../../components/actions/ActionErrorDetails.vue'
import LoadingSpinner from '../../components/LoadingSpinner.vue'
const state = useImportPage();
const count = computed(() => state.action.plan.value?.adoption?.adoptable ?? state.selection.selected.value.length)
const countLabel = computed(() => `${count.value} ${count.value === 1 ? 'Skill' : 'Skills'}`)
const staleDetails = computed(() => {
  const error = state.action.stale.value
  if (!error) return null
  const skill = error.skill || state.selection.selected.value.join(', ')
  return { ...error, skill, message: state.selection.selected.value.length === 1
    ? (state.action.context.value ? 'This Skill changed after you reviewed it.' : 'This Skill changed since the catalog loaded.') : error.message,
  hint: 'Reload the catalog and review the selection again.' }
})
const highFindings = computed(() => state.highRows.value.flatMap(row => row.findings.filter(finding => finding.severity === 'high')))
const highRisks: Record<string, string> = {
  'prompt-injection': 'Once activated, the flagged instructions could make an agent ignore its rules.',
  'destructive-command': 'The flagged commands could delete files or overwrite data.',
  'shell-pipe': 'The flagged commands could run code downloaded from a remote source.',
  'hidden-unicode': 'Hidden characters could disguise instructions.',
  'credential-path': 'The flagged instructions could access credential files.',
  secret: 'The flagged content could expose a secret.',
}
const riskSummary = computed(() => [...new Set(highFindings.value.map(finding =>
  highRisks[finding.rule] || 'Review the flagged content before activating the Skill.'
))].join(' '))
const highSummary = computed(() => {
  const rows = state.highRows.value
  if (!rows.length) return ''
  const reasons = [...new Set(highFindings.value.map(findingReason))]
  const single = rows.length === 1
  const findings = rows.reduce((total, row) => total + (row.summary.high || 0), 0)
  const rules = reasons.length ? ` (${reasons.join(', ')})` : ''
  return `${rows.length} ${single ? 'Skill has' : 'Skills have'} ${findings === 1 ? 'a High finding' : 'High findings'}${rules}. Accepting adds ${single ? 'it' : 'them'} to your Inbox. Activate ${single ? 'it' : 'them'} separately.`
})
const added = computed(() => state.action.receipt.value?.data?.adopted || 0)
const {
  stepHeading,
  back,
  action,
  step,
  busy,
  highRows,
  decided,
  counts,
  exclude,
  importMore,
  selection,
  elapsed,
} = state;
</script>

<template>
  <section
    class="import-page"
    :aria-busy="busy || selection.loading.value"
    aria-label="Bring installed Skills"
  >
    <ol class="flex flex-wrap gap-3 text-sm" aria-label="Import steps" role="list">
      <li v-for="(label, i) in ['Review', 'Resolve', 'Confirm']" :key="label"
        :aria-current="step === i + 1 ? 'step' : undefined"
        :class="step === i + 1 ? 'font-semibold text-primary underline underline-offset-4' : 'text-muted'">
        {{ label }}
      </li>
    </ol>
    <h1 ref="stepHeading" tabindex="-1">{{ ["Review installed Skills", "Resolve differences", "Confirm import"][step - 1] }}</h1>
    <p v-if="step !== 3">Installed files stay untouched.</p>
    <p v-if="selection.loading.value" role="status">
      <LoadingSpinner />
      Reading installed Skills &middot; {{ elapsed }}s
    </p>
    <UAlert
      v-if="selection.error.value || (action.error.value && !staleDetails)"
      color="error"
      title="Import needs attention"
      :description="selection.error.value || action.error.value"
    />
    <section v-if="staleDetails" aria-label="Import needs attention" role="alert">
      <ActionErrorDetails :error="staleDetails" show-item />
    </section>
    <UAlert
      v-if="selection.catalog.value && !selection.catalog.value.complete"
      color="error"
      title="Discovery incomplete. Reload after repairing source access."
    />
    <UButton
      variant="outline"
      v-if="
        staleDetails || selection.error.value ||
        (selection.catalog.value && !selection.catalog.value.complete)
      "
      label="Reload catalog"
      @click="importMore()"
    />
    <p v-if="busy" role="status">
      <LoadingSpinner />
      {{
        action.phase.value === "executing"
          ? `Adding ${selection.selected.value.length} Skills - this can take about half a minute`
          : `Checking ${selection.selected.value.length} Skills`
      }}... {{ elapsed }} s
    </p>
    <div v-if="step !== 3 && !selection.loading.value" class="flex gap-2 flex-wrap" aria-live="polite">
      <UBadge color="info"
        >{{ selection.selected.value.length }} selected</UBadge
      ><ImportStatusBadge
        v-if="decided"
        :status="`${decided} decided`"
      /><ImportStatusBadge
        v-for="c in counts"
        :key="c.label"
        :status="`${selection.catalog.value ? c.count : '\u2014'} ${c.label}`"
      />
    </div>
    <ImportCatalogTable v-if="step === 1 && !selection.loading.value && selection.catalog.value" :state="state" />
    <ImportConflictPanel v-if="step === 2 && !selection.loading.value" :state="state" />
    <template v-if="step === 3">
      <div v-if="action.receipt.value" role="status">
        <h2 class="font-semibold">{{ added }} {{ added === 1 ? 'Skill' : 'Skills' }} added to Inbox</h2>
      </div>
      <p v-else-if="action.plan.value && !highSummary">Selected Skills go to your Inbox for activation later.</p>
      <div class="review-scroll">
        <AdoptionResultTable
          v-if="action.plan.value || action.outcomeUnknown.value || action.receipt.value"
          :plan="action.plan.value || action.context.value"
          :outcome-unknown="action.outcomeUnknown.value"
          :receipt="action.receipt.value"
          :busy="busy"
          :allow-exclusion="!!action.plan.value"
          :excluded="selection.omitted.value"
          @exclude="exclude([$event])"
        />
      </div>
      <div v-if="action.plan.value" class="flex items-center gap-2">
        <p v-if="highSummary" id="import-high-summary">
          <span class="block">{{ highSummary }}</span>
          <span>Accepting saves your approval for this exact version. {{ riskSummary }}</span>
        </p>
        <UTooltip text="The scan checks known patterns and has file size, count and depth limits. Review any Skills that could not be fully scanned.">
          <UButton icon="i-lucide-info" aria-label="Scan limit information" variant="ghost" size="sm" />
        </UTooltip>
      </div>
      <div class="sb-action-row">
        <template v-if="action.receipt.value">
          <UButton variant="outline" label="View Inbox" :to="{ path: '/', query: { lifecycle: 'inbox' } }" />
          <UButton label="Import more" variant="outline" @click="importMore" />
        </template>
        <template v-else>
          <UButton variant="outline" label="Back" :disabled="busy" @click="back" />
          <UButton
            v-if="highRows.length > 1"
            variant="outline"
            :label="`Leave out ${highRows.length} with High findings`"
            :disabled="busy"
            @click="exclude(highRows.map(row => row.name))"
          />
          <UButton
            v-if="!staleDetails"
            data-import-primary
            :aria-describedby="highSummary ? 'import-high-summary' : undefined"
            :label="`${highRows.length ? 'Accept High findings and add' : 'Add'} ${countLabel} to Inbox`"
            :disabled="action.phase.value !== 'ready' || !!action.plan.value?.blocked || !count"
            :loading="action.phase.value === 'executing'"
            @click="action.execute()"
          />
        </template>
      </div>
    </template>
  </section>
</template>

<style scoped>
.import-page {
  height: calc(100dvh - 120px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  overflow: hidden;
}
.review-scroll {
  flex: 0 1 auto;
  min-height: 0;
  overflow: auto;
}
.sb-action-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  flex-shrink: 0;
}
</style>
