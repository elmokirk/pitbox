import { parseStoredColumns, REVIEW_TABLE_COLUMNS, TABLE_COLUMNS, type TableColumn } from '../../utils/skillTableColumns'

/** One column layout for the Skills list and a separate one for the Inbox review. */
export function useTableColumns(review = false) {
  const columns = useState<TableColumn[]>(review ? 'review-table-columns' : 'skill-table-columns', () => parseStoredColumns(null, review ? REVIEW_TABLE_COLUMNS : undefined))

  function setColumn(column: TableColumn, on: boolean) {
    if (column === 'name') return
    const chosen = new Set<string>(columns.value)
    if (on) chosen.add(column)
    else chosen.delete(column)
    columns.value = TABLE_COLUMNS.filter(item => item === 'name' || chosen.has(item))
  }

  return { columns, setColumn }
}
