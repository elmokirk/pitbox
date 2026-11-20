<script setup lang="ts">
import { useImportPage } from "../../composables/useImportPage";
import ImportCatalogTable from "../../components/skills/ImportCatalogTable.vue";
import ImportConflictPanel from "../../components/skills/ImportConflictPanel.vue";
import ImportStatusBadge from "../../components/skills/ImportStatusBadge.vue";
import AdoptionResultTable from "../../components/skills/AdoptionResultTable.vue";
const state = useImportPage();
const {
  stepHeading,
  back,
  action,
  step,
  busy,
  highMemory,
  highNames,
  highRows,
  units,
  conflicts,
  decided,
  counts,
  leaveHigh,
  viewSkills,
  importMore,
  resolve,
  confirmStep,
  selection,
  top,
  elapsed,
} = state;
</script>

<template>
  <section
    class="import-page"
    :aria-busy="busy || selection.loading.value"
    aria-label="Bring installed Skills"
  >
    <nav class="flex gap-2" aria-label="Import steps">
      <UButton
        v-for="(label, i) in ['Review', 'Resolve', 'Confirm']"
        :key="label"
        :label="`${i + 1} ${label}`"
        :variant="step === i + 1 ? 'solid' : 'outline'"
        :aria-current="step === i + 1 ? 'step' : undefined"
        :aria-disabled="
          busy ||
          (i === 2 && !selection.canReview.value) ||
          (i === 1 && !conflicts.length)
        "
        :disabled="
          busy ||
          (i === 2 && !selection.canReview.value) ||
          (i === 1 && !conflicts.length)
        "
        @click="
          i === 2
            ? confirmStep()
            : i === 1
              ? resolve(conflicts[0]!.name)
              : (step = 1)
        "
      />
    </nav>
    <h1 ref="stepHeading" tabindex="-1">{{ ["Review installed Skills", "Resolve differences", "Confirm import"][step - 1] }}</h1>
    <p>
      Installed files stay untouched.
      <UTooltip
        text="Ready means selectable. The scan checks known patterns only and is not a safety verdict."
        ><UButton
          icon="i-lucide-info"
          aria-label="Import safety information"
          variant="ghost"
      /></UTooltip>
    </p>
    <p v-if="selection.loading.value" role="status">
      Reading installed Skills &middot; {{ elapsed }}s
    </p>
    <UAlert
      v-if="selection.error.value || action.error.value"
      color="error"
      title="Import needs attention"
      :description="selection.error.value || action.error.value"
    />
    <UAlert
      v-if="selection.catalog.value && !selection.catalog.value.complete"
      color="error"
      title="Discovery incomplete. Reload after repairing source access."
    />
    <UButton
      variant="outline"
      v-if="
        selection.error.value ||
        (selection.catalog.value && !selection.catalog.value.complete)
      "
      label="Reload catalog"
      @click="selection.load()"
    />
    <p v-if="busy" role="status">
      {{
        action.phase.value === "executing"
          ? `Adding ${selection.selected.value.length} Skills - this can take about half a minute`
          : `Checking ${selection.selected.value.length} Skills`
      }}... {{ elapsed }} s
    </p>
    <div v-if="step !== 3" class="flex gap-2 flex-wrap" aria-live="polite">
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
    <ImportCatalogTable v-if="step === 1" :state="state" />
    <ImportConflictPanel v-if="step === 2" :state="state" />
    <template v-if="step === 3"
      ><section v-if="action.receipt.value" role="status">
        <h2>
          {{ action.receipt.value.data?.adopted || 0 }} Skills added to your
          workspace
        </h2>
        <h1 ref="stepHeading" tabindex="-1">{{ ["Review installed Skills", "Resolve differences", "Confirm import"][step - 1] }}</h1>
    <p>Added Skills are staged. Activate the ones you want agents to use.</p>
        <div class="sb-action-row">
          <UButton
            variant="outline"
            label="View Skills"
            @click="viewSkills"
          /><UButton
            label="Import more"
            variant="outline"
            @click="importMore"
          />
        </div>
      </section>
      <UButton
        variant="solid"
        class="self-start"
        v-if="highRows.length"
        :label="`Leave out ${highRows.length} Skills with High findings`"
        @click="leaveHigh" />
      <div
        class="review-scroll"
        @scroll="top = ($event.target as HTMLElement).scrollTop"
      >
        <p v-if="action.phase.value === 'previewing'" role="status">
          Preparing the review...
        </p>
        <AdoptionResultTable
          v-if="
            action.plan.value || action.context.value || action.receipt.value
          "
          :scroll-top="top"
          :units="units"
          :left-high="highNames"
          :plan="action.plan.value || action.context.value"
          :outcome-unknown="action.phase.value === 'failed'"
          :high-memory="highMemory"
          :receipt="action.receipt.value"
        />
      </div>
      <div v-if="!action.receipt.value" class="sb-action-row">
        <UButton
          variant="outline"
          label="Back"
          :disabled="busy"
          @click="back"
        /><UButton
          :variant="highRows.length ? 'outline' : 'solid'"
          data-import-primary
          :label="`Add ${selection.selected.value.length - highRows.length} Skills`"
          :disabled="
            action.phase.value !== 'ready' || !!action.plan.value?.blocked
          "
          @click="action.execute()"
        /></div
    ></template>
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
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.sb-action-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  flex-wrap: wrap;
  flex-shrink: 0;
}
:deep(button:disabled) {
  cursor: not-allowed;
  background: var(--sb-line);
  color: var(--sb-muted);
  opacity: 1;
}
</style>
