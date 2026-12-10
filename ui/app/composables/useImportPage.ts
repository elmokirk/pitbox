import { computed, ref, onMounted, onUnmounted, watch, nextTick, type Ref } from "vue";
import type { AdoptionCatalog } from '#shared/types/adoption';
import { useActionPlan } from "../composables/useActionPlan";
import { useAdoptionSelection } from "../composables/useAdoptionSelection";
import { useOperations } from './useOperations'
import { adoptionRows } from "../utils/adoptionResults";
import {
  importStatus,
  importDifference,
  filterImportUnits,
  reviewStatus,
} from "../utils/importReview";
import { loadHighMemory, saveHighMemory } from '../utils/importHighMemory';

export function useImportPage(lastComplete?: Ref<AdoptionCatalog | null>) {
  const action = useActionPlan(async () => {
      await $fetch('/api/registry', { query: { refresh: '1' } })
      await refreshNuxtData(['registry', 'harness-audit'])
    }, (): unknown => selection.error.value),
    selection = useAdoptionSelection(action, lastComplete);
  const stepHeading = ref<HTMLElement | null>(null)
  async function focusPrimary() { await nextTick(); document.querySelector<HTMLElement>('[data-import-primary]')?.focus() }
  async function undoNewest() { selection.undoNewest(); await focusPrimary() }
  const step = ref(1),
    search = ref(""),
    status = ref("All"),
    sort = ref("status"),
    top = ref(0),
    elapsed = ref(0);
  const newestConfirm = ref(false),
    active = ref(""),
    copy = ref(0);
  const busy = computed(() =>
    ["executing", "previewing"].includes(action.phase.value),
  );
  const { current: activeOperation } = useOperations()
  const started = ref(0)
  const cancelling = ref(false)
  const cancellationRequested = ref(false)
  const cancellationError = ref('')
  const executing = computed(() => action.phase.value === 'executing')
  const operation = computed(() => {
    const active = activeOperation.value
    return executing.value && active?.kind === 'adopt --all' && active.source === 'ui'
      && active.total === selection.selected.value.length && Date.parse(active.started_at || '') >= started.value ? active : null
  })
  const progress = computed(() => {
    const current = operation.value
    if (!current) return `Preparing to add ${selection.selected.value.length} Skills to Inbox`
    const eta = current.eta_seconds
    const remaining = eta ? eta >= 60 ? `about ${Math.ceil(eta / 60)} min left` : `about ${eta} s left` : ''
    return `Adding ${current.processed ?? current.done} of ${current.total} to Inbox${remaining ? ` · ${remaining}` : ''}`
  })
  watch(executing, running => {
    started.value = running ? Date.now() : 0
    cancellationRequested.value = false
    cancellationError.value = ''
  }, { flush: 'sync' })
  async function cancelImport() {
    const current = operation.value
    if (!current || cancelling.value || cancellationRequested.value) return
    cancelling.value = true
    cancellationError.value = ''
    try {
      await $fetch('/api/operations/cancel', { method: 'POST', body: { id: current.id } })
      if (executing.value) cancellationRequested.value = true
    } catch {
      if (executing.value) cancellationError.value = 'Pitbox could not request cancellation. Try again if the import is still running.'
    } finally { cancelling.value = false }
  }
  const catalogLocked = computed(() => busy.value || selection.loading.value || !!selection.error.value);
  const highMemory = ref<
    Record<string, ReturnType<typeof adoptionRows>[number]>
  >(loadHighMemory());
  const highNames = computed(() =>
    units.value
      .filter((u) => !!remembered(u))
      .map((u) => u.name),
  );
  function remembered(unit: (typeof units.value)[number]) {
    const chosen = selection.choices.value[unit.name]
    const sources = unit.divergent && chosen ? unit.sources.filter(source => source.source_id === chosen) : unit.sources
    return sources.map(source => highMemory.value[source.source_id || '']).find(Boolean);
  }
  function selectReady() {
    selection.selectConflictFree();
    for (const name of highNames.value) selection.select(name, false);
  }
  const highRows = computed(() =>
    adoptionRows(action.plan.value?.plan || [], []).filter(
      (r) => r.summary.high,
    ),
  );
  function rowStatus(unit: (typeof units.value)[number]) {
    return reviewStatus(
      unit,
      selection.choices.value[unit.name],
      highNames.value.includes(unit.name),
    );
  }
  async function reviewSelection() {
    if (!selection.canReview.value) return
    await action.preview({ kind: 'adoptSelected', sourceIds: [...selection.sourceIds.value], acceptFindings: true })
  }
  async function exclude(names: string[]) {
    for (const name of names) selection.select(name, false)
    if (selection.canReview.value) await reviewSelection()
    else step.value = 1
    await focusPrimary()
  }
  async function importMore() {
    step.value = 1;
    await selection.load();
  }
  const units = computed(() => selection.catalog.value?.units || []);
  const canSelectReady = computed(() => selection.canSelectConflictFree.value && selection.bulkAvailable.value.some(name => !highNames.value.includes(name)))
  const rows = computed(() =>
    filterImportUnits(units.value, search.value, "All", 'name').sort((a,b) => {
      const rank = (u: (typeof units.value)[number]) => ['High','Blocked','Needs decision','Ready','Already in workspace'].indexOf(rowStatus(u).startsWith('Decided') ? 'Ready' : rowStatus(u));
      return (sort.value === 'status' ? rank(a)-rank(b) : 0) || a.name.localeCompare(b.name)
    }).filter(
      (u) =>
        status.value === "All" ||
        rowStatus(u) === status.value ||
        (status.value === "Decided" && rowStatus(u).startsWith("Decided")),
    ),
  );
  const start = computed(() => Math.max(0, Math.floor(top.value / 56) - 5));
  const visible = computed(() =>
    rows.value.slice(start.value, start.value + 35).map((unit) => ({
      ...unit,
      agents: [...new Set(unit.sources.flatMap((source) => source.harnesses))],
      checked: selection.selected.value.includes(unit.name),
      disabled:
        catalogLocked.value ||
        ["Blocked", "Already in workspace"].includes(importStatus(unit)),
      status: rowStatus(unit),
      reason: remembered(unit)?.reason || importDifference(unit),
    })),
  );
  const conflicts = computed(() =>
    units.value.filter((u) => importStatus(u) === "Needs decision" && !selection.choices.value[u.name]),
  );
  const current = computed(() =>
    units.value.find((u) => u.name === active.value),
  );
  const newest = selection.newestCandidates;
  const decided = computed(
    () =>
      units.value.filter((u) => u.divergent && selection.choices.value[u.name])
        .length,
  );
  const counts = computed(() =>
    ["Ready", "High", "Needs decision", "Blocked", "Already in workspace"].map(
      (label) => ({
        label,
        count: units.value.filter((u) => rowStatus(u) === label).length,
      }),
    ),
  );
  watch(step, async () => { await nextTick(); stepHeading.value?.focus() })
  let timer: ReturnType<typeof setInterval>;
  onMounted(() => {
    timer = setInterval(() => {
      if (selection.loading.value || busy.value) elapsed.value++;
    }, 1000);
    void selection.load();
  });
  onUnmounted(() => {
    clearInterval(timer);
    selection.cancel();
  });
  watch([busy, selection.loading], () => {
    elapsed.value = 0;
  });
  watch(
    () => action.plan.value,
    (plan) => {
      if (!plan) return;
      for (const row of highRows.value) {
        const id = selection.choices.value[row.name];
        if (id) highMemory.value[id] = row;
      }
      saveHighMemory(highMemory.value);
    },
  );
  watch(selection.catalog, catalog => {
    if (!catalog) return;
    const ids = new Set(catalog.units.flatMap(unit => unit.sources.map(source => source.source_id)));
    highMemory.value = Object.fromEntries(Object.entries(highMemory.value).filter(([id]) => ids.has(id)));
    saveHighMemory(highMemory.value);
    for (const name of highNames.value) if (selection.selected.value.includes(name)) selection.select(name, false);
  });
  watch([search, status, sort], () => {
    top.value = 0;
  });
  watch([active, copy], () => {
    selection.cancelCompare();
    const u = current.value,
      source = u?.sources[copy.value === 0 ? 1 : copy.value],
      base = u?.sources[0];
    if (source?.source_id && base?.source_id)
      void selection.compare(source.source_id, base.source_id);
  });
  const comparisonDiff = computed(() =>
    selection.diff.value
      ? {
          ...selection.diff.value,
          files: selection.diff.value.files.filter(
            (file) => file.status !== "same",
          ),
        }
      : null,
  );
  function back() {
    action.cancel();
    step.value = 1;
  }
  function chooseCurrent() {
    const source = current.value?.sources[copy.value];
    if (current.value && source?.source_id)
      selection.chooseSource(current.value.name, source.source_id);
  }
  function resolve(name: string) {
    active.value = name;
    copy.value = 0;
    step.value = 2;
  }
  function pickNewest() {
    selection.selectNewest();
    newestConfirm.value = false;
  }
  async function confirmStep() {
    if (action.blockIfWorkspaceUnavailable()) return
    if (selection.canReview.value) {
      step.value = 3;
      top.value = 0;
      await reviewSelection();
    }
  }
  function move(event: KeyboardEvent, index: number) {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const next =
      conflicts.value[
        (index +
          (event.key === "ArrowDown" ? 1 : -1) +
          conflicts.value.length) %
          conflicts.value.length
      ];
    if (next) {
      resolve(next.name);
      const buttons = (event.currentTarget as HTMLElement).parentElement?.querySelectorAll('button')
      buttons?.[conflicts.value.indexOf(next)]?.focus();
    }
  }

  return {
    operation, progress, cancelling, cancellationRequested, cancellationError, cancelImport, executing,
    stepHeading, focusPrimary, undoNewest,
    canSelectReady,
    comparisonDiff,
    back,
    chooseCurrent,
    action,
    step,
    newestConfirm,
    busy,
    catalogLocked,
    highMemory,
    highNames,
    highRows,
    units,
    rows,
    start,
    visible,
    conflicts,
    current,
    newest,
    decided,
    counts,
    remembered,
    selectReady,
    rowStatus,
    exclude,
    importMore,
    resolve,
    pickNewest,
    confirmStep,
    move,
    selection,
    search,
    status,
    sort,
    top,
    elapsed,
    active,
    copy,
  };
}
