<script setup lang="ts">
import { COLUMNS_STORAGE_KEY, COLUMNS_STORAGE_VERSION, parseStoredColumns, TABLE_COLUMNS } from '../../utils/skillTableColumns'
import { columnLabel } from '../../utils/view/tableColumns'
import { useTableColumns } from '../../composables/view/useTableColumns'

const { columns, setColumn } = useTableColumns()

function readStored() {
  try { return localStorage.getItem(COLUMNS_STORAGE_KEY) }
  catch { return null }
}
onMounted(() => { columns.value = parseStoredColumns(readStored()) })
watch(columns, (value) => {
  try { localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify({ version: COLUMNS_STORAGE_VERSION, columns: value })) }
  catch { /* ignored */ }
}, { deep: true })

const items = computed(() => TABLE_COLUMNS.map(column => ({
  type: 'checkbox' as const,
  label: columnLabel(column),
  checked: columns.value.includes(column),
  disabled: column === 'name',
  onUpdateChecked: (on: boolean) => setColumn(column, on)
})))
</script>
<template>
  <UDropdownMenu :items="items" :content="{ align: 'end' }">
    <UButton icon="i-lucide-columns-3" color="neutral" variant="ghost" size="xs" aria-label="Choose table columns" label="Columns" />
  </UDropdownMenu>
</template>
