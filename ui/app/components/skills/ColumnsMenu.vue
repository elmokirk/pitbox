<script setup lang="ts">
import { columnChoices, COLUMNS_STORAGE_KEY, COLUMNS_STORAGE_VERSION, parseStoredColumns, REVIEW_COLUMNS_STORAGE_KEY, REVIEW_TABLE_COLUMNS, type TableColumn } from '../../utils/skillTableColumns'
import { columnLabel } from '../../utils/view/tableColumns'
import { useTableColumns } from '../../composables/view/useTableColumns'

const props = defineProps<{ review?: boolean }>()
const { columns, setColumn } = useTableColumns(props.review)
const storageKey = props.review ? REVIEW_COLUMNS_STORAGE_KEY : COLUMNS_STORAGE_KEY

function readStored() {
  try { return localStorage.getItem(storageKey) }
  catch { return null }
}
onMounted(() => { columns.value = parseStoredColumns(readStored(), props.review ? REVIEW_TABLE_COLUMNS : undefined) })
function chooseColumn(column: TableColumn, on: boolean) {
  setColumn(column, on)
  try { localStorage.setItem(storageKey, JSON.stringify({ version: COLUMNS_STORAGE_VERSION, columns: columns.value })) }
  catch { /* ignored */ }
}

const items = computed(() => columnChoices(props.review).map(column => ({
  type: 'checkbox' as const,
  label: columnLabel(column),
  checked: columns.value.includes(column),
  disabled: column === 'name',
  onUpdateChecked: (on: boolean) => chooseColumn(column, on)
})))
</script>
<template>
  <UDropdownMenu :items="items" :content="{ align: 'end' }">
    <UButton icon="i-lucide-columns-3" color="neutral" variant="ghost" size="xs" aria-label="Choose table columns" label="Columns" />
  </UDropdownMenu>
</template>
