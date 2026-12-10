<script setup lang="ts">
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import type { useImportPage } from "../../composables/useImportPage";
import ImportStatusBadge from "./ImportStatusBadge.vue";
import AgentTargetLabel from "../brand/AgentTargetLabel.vue";
const props = defineProps<{ state: ReturnType<typeof useImportPage> }>();
const {
  canSelectReady,
  newestConfirm,
  catalogLocked,
  rows,
  start,
  visible,
  conflicts,
  newest,
  selectReady,
  resolve,
  pickNewest,
  confirmStep,
  selection,
  search,
  status,
  sort,
  top,
} = props.state;
</script>

<template>
    <div class="sb-action-row">
      <UInput
        v-model="search"
        aria-label="Search Skills"
        placeholder="Search Skills"
      /><USelect
        v-model="status"
        :items="[
          'All',
          'Ready',
          'Needs decision',
          'Blocked',
          'Already in workspace',
          'High',
          'Decided',
        ]"
        aria-label="Filter status"
      /><USelect
        v-model="sort"
        :items="[
          { label: 'Name', value: 'name' },
          { label: 'Status', value: 'status' },
        ]"
        aria-label="Sort Skills"
      />
    </div>
    <div
      class="review-scroll"
      @scroll="top = ($event.target as HTMLElement).scrollTop"
    >
      <table>
        <thead>
          <tr>
            <th>Select</th>
            <th>Skill</th>
            <th>Agents</th>
            <th>Status</th>
            <th>Difference</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          <tr aria-hidden="true" :style="{ height: `${start * 56}px` }">
            <td colspan="6" />
          </tr>
          <tr v-for="unit in visible" :key="unit.name" class="unit-row">
            <td>
              <label class="selection-hit"
                ><input
                  type="checkbox"
                  :aria-label="`Select ${unit.name}`"
                  :checked="unit.checked"
                  :disabled="unit.disabled"
                  @change="
                    selection.select(
                      unit.name,
                      ($event.target as HTMLInputElement).checked,
                    )
                  "
              /></label>
            </td>
            <td>{{ unit.name }}</td>
            <td>
              <AgentTargetLabel
                v-for="agent in unit.agents"
                :key="agent"
                :target="agent"
                short
              />
            </td>
            <td><ImportStatusBadge :status="unit.status" /></td>
            <td>
              <span class="difference" :title="unit.reason || undefined">{{
                unit.reason
              }}</span>
            </td>
            <td>
              <UButton
                v-if="unit.status === 'Already in workspace'"
                :to="`/skills/${encodeURIComponent(unit.name)}`"
                label="Open Skill"
                variant="link"
              /><UButton
                v-if="unit.status === 'Needs decision' || unit.status.startsWith('Decided')"
                label="Resolve"
                variant="ghost"
                size="xs"
                :disabled="unit.disabled"
                @click="resolve(unit.name)"
              />
            </td>
          </tr>
          <tr
            aria-hidden="true"
            :style="{
              height: `${Math.max(0, rows.length - start - visible.length) * 56}px`,
            }"
          >
            <td colspan="6" />
          </tr>
        </tbody>
      </table>
    </div>
    <div class="sb-action-row">
      <UButton
        variant="outline"
        label="Select all ready"
        :disabled="!canSelectReady"
        @click="selectReady()"
      /><UPopover
        v-model:open="newestConfirm"
        :content="{ side: 'top', align: 'start', collisionPadding: 16 }"
        ><UButton
          variant="outline"
          label="Select newest"
          :disabled="
            catalogLocked || !newest.length || !selection.catalog.value?.complete
          " /><template #content
          ><div class="p-4">
            <p>
              Pick the most recently changed copy for {{ newest.length }} Skills
              with differing content? {{ state.decided.value ? `${state.decided.value} ${state.decided.value === 1 ? "Skill you already decided is" : "Skills you already decided are"} kept.` : "" }}
            </p>
            <div class="sb-action-row">
              <UButton
                variant="outline"
                label="Select newest copies"
                @click="pickNewest"
              /><UButton
                variant="outline"
                label="Cancel"
                @click="newestConfirm = false"
              />
            </div></div></template></UPopover
      ><UButton
        v-if="selection.newestUndo.value"
        label="Undo select newest"
        variant="outline"
        @click="state.undoNewest()"
      /><UButton
        variant="outline"
        label="Clear selection"
        :disabled="!selection.canClearSelection.value"
        @click="selection.clearSelection(); ($event?.currentTarget as HTMLElement | undefined)?.closest('section')?.querySelector<HTMLInputElement>('input')?.focus()"
      /><UTooltip
        :text="
          conflicts.length
            ? 'Choose installed copies'
            : 'Select Skills with differing content to resolve'
        "
        ><span
          ><UButton
            variant="outline"
            :label="`Resolve differences (${conflicts.length})`"
            :disabled="catalogLocked || !conflicts.length"
            @click="resolve(conflicts[0]!.name)" /></span></UTooltip
      ><WorkspaceActionTooltip write v-slot="{ busy }"><UButton
        variant="solid"
        data-import-primary
        label="Review selected Skills"
        :disabled="busy || !selection.canReview.value"
        @click="confirmStep()"
      /></WorkspaceActionTooltip>
    </div>
</template>
<style scoped>
.selection-hit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  cursor: pointer;
}
input[type="checkbox"] {
  width: 16px;
  height: 16px;
  margin: 0;
}

.review-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
}
th,
td {
  padding: 8px;
  text-align: left;
  overflow-wrap: anywhere;
}
th:first-child {
  width: 65px;
}
thead {
  position: sticky;
  top: 0;
  background: var(--sb-canvas);
}
.unit-row {
  height: 56px;
  border-bottom: 1px solid var(--sb-line);
}

.sb-action-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.difference {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 20px;
}
.unit-row td {
  height: 56px;
  max-height: 56px;
}
.unit-row td:nth-child(3) {
  white-space: normal;
  overflow: hidden;
}
.unit-row td:nth-child(3) :deep(.agent-target-label) {
  margin-right: 4px;
}
tr[aria-hidden] td {
  padding: 0;
}

th:nth-child(2) {
  width: 14%;
}
th:nth-child(3) {
  width: 300px;
}
th:nth-child(4) {
  width: 135px;
}
th:last-child {
  width: 110px;
}
.unit-row td:nth-child(3) :deep([data-target-label]) {
  margin-right: 6px;
}
@media (max-width: 1279px) {
  .unit-row td:nth-child(3) :deep(.brand-label) {
    display: none;
  }
  th:nth-child(3) {
    width: 20%;
  }
}
:deep(button:disabled) {
  cursor: not-allowed;
  background: var(--sb-line);
  color: var(--sb-muted);
  opacity: 1;
}
</style>
