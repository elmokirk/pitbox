export function toggleItem<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter(entry => entry !== item) : [...list, item]
}
