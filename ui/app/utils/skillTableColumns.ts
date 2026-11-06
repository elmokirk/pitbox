export const TABLE_COLUMNS = ['name', 'author', 'version', 'lifecycle', 'installations', 'library', 'layer', 'labels', 'packs', 'added', 'updated', 'updated_by', 'source'] as const
export type TableColumn = (typeof TABLE_COLUMNS)[number]

export const DEFAULT_TABLE_COLUMNS: TableColumn[] = ['name', 'author', 'version', 'lifecycle', 'installations', 'library']
export const COLUMNS_STORAGE_KEY = 'skill-table-columns'

/** Parses stored column state: valid stored lists win over defaults; unknown values are dropped; the name column is always kept visible. */
export function parseStoredColumns(raw: string | null): TableColumn[] {
  let stored: unknown
  if (raw) {
    try { stored = JSON.parse(raw) } catch { stored = undefined }
  }
  if (!Array.isArray(stored) || !stored.length) return [...DEFAULT_TABLE_COLUMNS]
  const picked = [...new Set(stored.filter((column): column is TableColumn =>
    column !== 'name' && (TABLE_COLUMNS as readonly string[]).includes(column)))]
  return ['name', ...TABLE_COLUMNS.filter(column => picked.includes(column))]
}
