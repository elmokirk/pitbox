import { parseStoredColumns, TABLE_COLUMNS, type TableColumn } from '../../utils/skillTableColumns'

export function useTableColumns() {
  const columns = useState<TableColumn[]>('skill-table-columns', () => parseStoredColumns(null))

  function setColumn(column: TableColumn, on: boolean) {
    if (column === 'name') return
    const chosen = new Set<string>(columns.value)
    if (on) chosen.add(column)
    else chosen.delete(column)
    columns.value = TABLE_COLUMNS.filter(item => item === 'name' || chosen.has(item))
  }

  return { columns, setColumn }
}
