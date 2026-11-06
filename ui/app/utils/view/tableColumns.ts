export function columnLabel(column: string) {
  if (column === 'lifecycle') return 'Status'
  if (column === 'labels') return 'Tags'
  if (column === 'updated_by') return 'Updated by'
  return column[0]!.toUpperCase() + column.slice(1)
}
