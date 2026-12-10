export const CATALOG_PAGE_SIZE = 50

export function pageCount(total: number, pageSize: number) {
  return Math.ceil(total / pageSize)
}
