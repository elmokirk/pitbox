<script setup lang="ts">
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import type { useImportPage } from "../../composables/useImportPage";
import ImportStatusBadge from "./ImportStatusBadge.vue";
import AgentTargetLabel from "../brand/AgentTargetLabel.vue";
import DiffViewer from "../diff/DiffViewer.vue";
const props = defineProps<{ state: ReturnType<typeof useImportPage> }>();
const {
  chooseCurrent,
  comparisonDiff,
  rowStatus,
  step,
  busy,
  conflicts,
  current,
  resolve,
  confirmStep,
  move,
  selection,
  active,
  copy,
} = props.state;
</script>

<template>
  <div class="resolve-layout">
    <nav aria-label="Conflicts">
      <button
        v-for="(unit, i) in conflicts"
        :key="unit.name"
        class="conflict"
        :aria-current="active === unit.name"
        @click="resolve(unit.name)"
        @keydown="move($event, i)"
      >
        {{ unit.name }}
        <ImportStatusBadge :status="rowStatus(unit)" />
      </button>
    </nav>
    <section
      v-if="current"
      class="resolve-detail"
      aria-label="Resolve selected Skill"
    >
      <h2>{{ current.name }}</h2>
      <p>{{ current.difference }}</p>
      <div class="sb-action-row">
        <UButton
          v-for="(source, i) in current.sources"
          variant="outline"
          :color="copy === i ? 'primary' : 'neutral'"
          :key="i"
          :title="source.path"
          :aria-pressed="copy === i"
          @click="copy = i"
          >Copy {{ i + 1 }}
          <ImportStatusBadge
            v-if="selection.choices.value[current.name] === source.source_id"
            :status="source.newest ? 'Chosen (newest)' : 'Chosen'" />
          <AgentTargetLabel
            v-for="agent in source.harnesses"
            :key="agent"
            :target="agent"
        /></UButton>
      </div>
      <ul>
        <li v-for="file in current.changed_files" :key="file.path">
          {{ file.kind }}: {{ file.path }}
        </li>
      </ul>
      <div class="sb-action-row">
        <UButton
          variant="solid"
          label="Use this copy"
          :disabled="busy || selection.invalidSource(current.sources[copy]!)"
          @click="chooseCurrent"
        /><UButton variant="outline" label="Back" @click="step = 1" /><WorkspaceActionTooltip write v-slot="{ busy }"><UButton
          variant="outline"
          label="Review selected Skills"
          :disabled="busy || !selection.canReview.value"
          @click="confirmStep()"
        /></WorkspaceActionTooltip>
      </div>
      <p
        v-if="selection.comparing.value"
        role="status"
        class="compare-skeleton"
      >
        Loading comparison...
      </p>
      <UButton
        v-if="selection.comparing.value"
        label="Cancel"
        variant="outline"
        @click="selection.cancelCompare()"
      />
      <p v-if="selection.compareError.value" role="alert">
        {{ selection.compareError.value }}
      </p>
      <p v-if="copy === 0">Copy 1 compared with Copy 2</p>
      <DiffViewer
        :old-label="`Copy 1 (base)`"
        :new-label="`Copy ${copy === 0 ? 2 : copy + 1}`"
        v-if="selection.diff.value"
        :diff="comparisonDiff!"
      />
    </section>
  </div>
</template>
<style scoped>
.compare-skeleton::after {
  content: "";
  display: block;
  height: 64px;
  margin-top: 8px;
  border-radius: var(--sb-radius);
  background: var(--sb-line);
}
.resolve-layout {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}
.resolve-layout {
  overflow: auto;
}
.resolve-layout > * {
  overflow: visible;
  min-height: 0;
  padding: 12px;
}
.conflict {
  display: block;
  padding: 8px;
  width: 100%;
  text-align: left;
}
.sb-action-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  flex-wrap: wrap;
  flex-shrink: 0;
}
.resolve-detail :deep(.diff-scroll),
.resolve-detail :deep(.diff-layout nav) {
  overflow: visible;
  max-height: none;
}
.resolve-detail :deep(pre) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  min-width: 0;
}
:deep(button:disabled) {
  cursor: not-allowed;
  background: var(--sb-line);
  color: var(--sb-muted);
  opacity: 1;
}
</style>
