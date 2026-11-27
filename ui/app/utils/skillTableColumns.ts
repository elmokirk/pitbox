export const TABLE_COLUMNS = ['name', 'author', 'source_owner', 'version', 'lifecycle', 'installations', 'library', 'prefix', 'source_date', 'layer', 'labels', 'packs', 'added', 'updated', 'updated_by', 'source'] as const
export type TableColumn = (typeof TABLE_COLUMNS)[number]

export const DEFAULT_TABLE_COLUMNS: TableColumn[] = ['name', 'author', 'source_owner', 'lifecycle', 'installations', 'library', 'prefix', 'source_date']
export const COLUMNS_STORAGE_KEY = 'skill-table-columns'
export const COLUMNS_STORAGE_VERSION = 1
const PREVIOUS_DEFAULT: TableColumn[] = ['name', 'author', 'version', 'lifecycle', 'installations', 'library']

export function parseStoredColumns(raw: string | null): TableColumn[] {
  let stored: unknown
  if (raw) {
    try { stored = JSON.parse(raw) } catch { stored = undefined }
  }
  const legacy = Array.isArray(stored)
  const selected = stored && typeof stored === 'object' && 'version' in stored && 'columns' in stored && stored.version === COLUMNS_STORAGE_VERSION
    ? stored.columns
    : stored
  if (!Array.isArray(selected) || !selected.length) return [...DEFAULT_TABLE_COLUMNS]
  if (legacy && selected.length === PREVIOUS_DEFAULT.length && PREVIOUS_DEFAULT.every((column, index) => selected[index] === column)) return [...DEFAULT_TABLE_COLUMNS]
  const picked = [...new Set(selected.filter((column): column is TableColumn =>
    column !== 'name' && (TABLE_COLUMNS as readonly string[]).includes(column)))]
  return ['name', ...TABLE_COLUMNS.filter(column => picked.includes(column))]
}
