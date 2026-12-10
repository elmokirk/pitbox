export const TABLE_COLUMNS = ['name', 'description', 'findings', 'author', 'source_owner', 'version', 'lifecycle', 'installations', 'library', 'prefix', 'source_date', 'layer', 'labels', 'packs', 'added', 'updated', 'updated_by', 'source'] as const
export type TableColumn = (typeof TABLE_COLUMNS)[number]

export const DEFAULT_TABLE_COLUMNS: TableColumn[] = ['name', 'author', 'source_owner', 'version', 'lifecycle', 'installations', 'library', 'prefix', 'source_date']
/** The Inbox review keeps its own layout: what a reviewer needs before activation. */
export const REVIEW_TABLE_COLUMNS: TableColumn[] = ['name', 'description', 'findings', 'version', 'lifecycle']
export const COLUMNS_STORAGE_KEY = 'skill-table-columns'
export const REVIEW_COLUMNS_STORAGE_KEY = 'review-table-columns'
/** Findings are read for Inbox roots only, so only the review offers the column. */
export const columnChoices = (review: boolean) => TABLE_COLUMNS.filter(column => review || column !== 'findings')
export const COLUMNS_STORAGE_VERSION = 2
const PREVIOUS_DEFAULT: TableColumn[] = ['name', 'author', 'version', 'lifecycle', 'installations', 'library']
const PROVENANCE_DEFAULT = DEFAULT_TABLE_COLUMNS.filter(column => column !== 'version')

export function parseStoredColumns(raw: string | null, defaults: TableColumn[] = DEFAULT_TABLE_COLUMNS): TableColumn[] {
  let stored: unknown
  if (raw) {
    try { stored = JSON.parse(raw) } catch { stored = undefined }
  }
  const version = stored && typeof stored === 'object' && 'version' in stored ? stored.version : undefined
  const selected = stored && typeof stored === 'object' && 'columns' in stored && (version === 1 || version === COLUMNS_STORAGE_VERSION)
    ? stored.columns : stored
  if (!Array.isArray(selected) || !selected.length) return [...defaults]
  const previous = Array.isArray(stored) ? PREVIOUS_DEFAULT : version === 1 ? PROVENANCE_DEFAULT : undefined
  if (previous?.length === selected.length && previous.every((column, index) => selected[index] === column)) return [...DEFAULT_TABLE_COLUMNS]
  const picked = [...new Set(selected.filter((column): column is TableColumn =>
    column !== 'name' && (TABLE_COLUMNS as readonly string[]).includes(column)))]
  return ['name', ...TABLE_COLUMNS.filter(column => picked.includes(column))]
}
