export function columnLabel(column: string) {
  if (column === 'author') return 'Declared author'
  if (column === 'source_owner') return 'Verified owner'
  if (column === 'source_date') return 'Source date'
  if (column === 'lifecycle') return 'Status'
  if (column === 'bundle') return 'Bundle'
  if (column === 'labels') return 'Tags'
  if (column === 'updated_by') return 'Updated by'
  return column[0]!.toUpperCase() + column.slice(1)
}
