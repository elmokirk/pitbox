import { describe, expect, it } from 'vitest'
import { COLUMNS_STORAGE_KEY, DEFAULT_TABLE_COLUMNS, parseStoredColumns } from '../../app/utils/skillTableColumns'

describe('skill table columns', () => {
  it('returns the default column list when storage is empty or invalid', () => {
    expect(parseStoredColumns(null)).toEqual(DEFAULT_TABLE_COLUMNS)
    expect(parseStoredColumns('')).toEqual(DEFAULT_TABLE_COLUMNS)
    expect(parseStoredColumns('not-json')).toEqual(DEFAULT_TABLE_COLUMNS)
    expect(parseStoredColumns('{}')).toEqual(DEFAULT_TABLE_COLUMNS)
  })

  it('restores a stored list and gives it precedence over defaults', () => {
    expect(parseStoredColumns(JSON.stringify(['name', 'labels']))).toEqual(['name', 'labels'])
    expect(parseStoredColumns(JSON.stringify(['name', 'author', 'version', 'lifecycle', 'installations', 'library', 'layer', 'labels'])))
      .toEqual(['name', 'author', 'version', 'lifecycle', 'installations', 'library', 'layer', 'labels'])
  })

  it('shows provenance columns when restoring the previous default layout', () => {
    const previous = JSON.stringify(['name', 'author', 'version', 'lifecycle', 'installations', 'library'])
    expect(parseStoredColumns(previous)).toEqual(DEFAULT_TABLE_COLUMNS)
  })

  it('preserves an explicit choice matching the old defaults in versioned storage', () => {
    const columns = ['name', 'author', 'version', 'lifecycle', 'installations', 'library']
    expect(parseStoredColumns(JSON.stringify({ version: 1, columns }))).toEqual(columns)
  })

  it('restores a versioned custom layout that excludes Version', () => {
    const columns = ['name', 'source_owner', 'installations', 'source_date']
    expect(parseStoredColumns(JSON.stringify({ version: 1, columns }))).toEqual(columns)
  })

  it('always keeps the name column visible even if the stored state excludes it', () => {
    expect(parseStoredColumns(JSON.stringify(['labels', 'layer']))).toEqual(['name', 'layer', 'labels'])
    expect(parseStoredColumns(JSON.stringify([]))).toEqual(DEFAULT_TABLE_COLUMNS)
    expect(parseStoredColumns(JSON.stringify(['name']))).toEqual(['name'])
  })

  it('drops unknown stored values and deduplicates', () => {
    expect(parseStoredColumns(JSON.stringify(['author', 'bogus', 'author']))).toEqual(['name', 'author'])
    expect(COLUMNS_STORAGE_KEY).toBe('skill-table-columns')
  })
})
