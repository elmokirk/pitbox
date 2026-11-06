/** Returns a new list with `item` removed when present, appended otherwise. */
export function toggleItem<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter(entry => entry !== item) : [...list, item]
}
