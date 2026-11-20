<script setup lang="ts">
import { computed, ref } from "vue";
import type { ActionPreview, ActionReceipt } from "#shared/types/pitbox";
import type { AdoptionUnit } from "#shared/types/adoption";
import { importStatus, importDifference } from "../../utils/importReview";
import {
  adoptionRows,
  adoptionBuckets,
} from "../../utils/adoptionResults";
import ImportStatusBadge from "./ImportStatusBadge.vue";
const props = defineProps<{
  plan?: ActionPreview | null;
  receipt?: ActionReceipt | null;
  units?: AdoptionUnit[];
  leftHigh?: string[];
  scrollTop?: number;
  outcomeUnknown?: boolean;
  highMemory?: Record<string, ReturnType<typeof adoptionRows>[number]>;
}>();
const expanded = ref(false),
  showAll = ref(false);
const rows = computed(() => {
  const skipped = (props.receipt?.data?.skipped ||
    props.plan?.adoption?.skipped ||
    []) as Array<{ name: string; reason: string }>;
  const result = adoptionRows(
    props.receipt?.actions || props.plan?.plan || [],
    skipped,
    !!props.receipt,
  );
  if (props.receipt) {
    for (const pending of adoptionRows(props.plan?.plan || [], [])) {
      if (!result.some((row) => row.name === pending.name))
        result.push({
          ...pending,
          status: "Outcome unknown",
          reason:
            "No result for this Skill. Check Skills before another review.",
        });
    }
  }
  return result;
});
const allRows = computed(() =>
  rows.value.map((row) => {
    const unit = props.units?.find((u) => u.name === row.name);
    if (props.leftHigh?.includes(row.name) && row.status === "Left out")
      return {
        ...row,
        ...Object.values(props.highMemory || {}).find(
          (r) => r.name === row.name,
        ),
        status: "Left out",
      };
    if (
      unit &&
      ["Blocked", "Already in workspace"].includes(importStatus(unit))
    )
      return {
        ...row,
        status: importStatus(unit),
        reason: importDifference(unit) || "",
      };
    return props.outcomeUnknown && row.status === "Will be added"
      ? {
          ...row,
          status: "Outcome unknown",
          reason:
            "No receipt received. Check Skills before starting another review.",
        }
      : row;
  }),
);
const buckets = computed(() =>
  Object.fromEntries(
    Object.entries(adoptionBuckets(allRows.value)).filter(
      ([, count]) => count > 0,
    ),
  ),
);
const lowerCount = computed(() =>
  rows.value.reduce(
    (n, r) => n + (r.summary?.medium || 0) + (r.summary?.low || 0),
    0,
  ),
);
const attention = computed(() =>
  allRows.value.filter(
    (r) =>
      r.status === "Outcome unknown" ||
      r.status === "Blocked" ||
      r.status === "Left out" ||
      (r.summary?.high || 0) > 0 ||
      (expanded.value && (r.summary?.medium || 0) + (r.summary?.low || 0) > 0),
  ),
);
const visible = computed(() =>
  showAll.value ? allRows.value : attention.value,
);
const scrollTop = computed(() => props.scrollTop || 0);
const start = computed(() => Math.max(0, Math.floor(scrollTop.value / 80) - 4));
const windowRows = computed(() =>
  visible.value.slice(start.value, start.value + 35),
);
const showReason = computed(() =>
  rows.value.some((r) => r.status !== "Will be added"),
);
</script>
<template>
  <section aria-label="Import results">
    <UButton v-if="outcomeUnknown" to="/" label="Check Skills" variant="link" />
    <div class="flex gap-2 mb-3" aria-live="polite">
      <ImportStatusBadge
        v-for="(count, label) in buckets"
        :key="label"
        :status="`${count} ${label}`"
      />
    </div>
    <UAlert
      v-if="plan?.blocked"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Batch blocked"
      description="Leave out the Skills with High findings, then review again."
    />
    <UAlert
      v-for="(error, i) in receipt?.errors || []"
      :key="i"
      color="error"
      title="Blocked"
      :description="String((error as any).message || error)"
    />
    <UButton
      v-if="lowerCount"
      :label="`${expanded ? 'Hide' : 'Show'} Medium and Low (${lowerCount})`"
      :aria-expanded="expanded"
      variant="ghost"
      @click="expanded = !expanded"
    />
    <UButton
      :label="
        showAll
          ? 'Show Skills needing attention'
          : `Show all ${rows.length} Skills`
      "
      :aria-pressed="showAll"
      variant="ghost"
      @click="showAll = !showAll"
    />
    <p v-if="!attention.length && !receipt && !outcomeUnknown" role="status">
      All {{ rows.length }} Skills are ready to be added.
    </p>
    <p v-if="receipt && !attention.length" role="status">
      {{ receipt.data?.adopted || 0 }} Skills added.
    </p>
    <table v-if="visible.length" class="w-full">
      <thead>
        <tr>
          <th>Skill</th>
          <th>Result</th>
          <th v-if="showReason">Reason</th>
          <th>Findings</th>
        </tr>
      </thead>
      <tbody>
        <tr aria-hidden="true" :style="{ height: `${start * 80}px` }">
          <td colspan="4" />
        </tr>
        <tr v-for="(row, i) in windowRows" :key="i">
          <td>{{ row.name }}</td>
          <td><ImportStatusBadge :status="row.status" /></td>
          <td v-if="showReason">
            {{
              row.reason ||
              (row.status === "Will be added" ? "" : "Review this result")
            }}
          </td>
          <td>
            <template v-for="level in ['high', 'medium', 'low']" :key="level"
              ><UBadge
                v-if="
                  (row.summary?.[level] || 0) > 0 &&
                  (level === 'high' || expanded)
                "
                :color="
                  level === 'high'
                    ? 'error'
                    : level === 'medium'
                      ? 'warning'
                      : 'neutral'
                "
                >{{ level.charAt(0).toUpperCase() + level.slice(1) }}
                {{ row.summary?.[level] || 0 }}</UBadge
              ></template
            >
            <p
              v-for="(finding, j) in row.findings.filter(
                (f: any) => expanded || f.severity === 'high',
              )"
              :key="j"
            >
              {{ finding.member ? `${finding.member}: ` : '' }}{{ finding.excerpt || finding.message || 'Inspect this pattern' }}{{ finding.count > 1 ? ` ×${finding.count}` : '' }}
            </p>
          </td>
        </tr>
        <tr
          aria-hidden="true"
          :style="{
            height: `${Math.max(0, visible.length - start - windowRows.length) * 80}px`,
          }"
        >
          <td colspan="4" />
        </tr>
      </tbody>
    </table>
  </section>
</template>
<style scoped>
th,
td {
  text-align: left;
  padding: 8px;
  overflow-wrap: anywhere;
}
table {
  table-layout: fixed;
}
</style>
