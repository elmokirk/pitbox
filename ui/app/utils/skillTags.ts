import { labelKey, normalizeLabels, type TagUsage } from '../../../scripts/lib/labels.mjs'
export { normalizeLabels, tagVocabulary, validateLabels } from '../../../scripts/lib/labels.mjs'

/** Saved tags keep their counts and spelling; unsaved session tags follow them. */
export function sessionTagVocabulary(known: TagUsage[], draft: Record<string, string[]>, addAll: string[]): TagUsage[] {
  const saved = new Map<string, TagUsage>()
  for (const tag of known) if (!saved.has(labelKey(tag.label))) saved.set(labelKey(tag.label), tag)
  const labels = normalizeLabels([...Object.values(draft).flat(), ...addAll], [...saved.values()])
  return [...saved.values(), ...labels.filter(label => !saved.has(labelKey(label))).map(label => ({ label, count: 0 }))]
}

/** Skills whose normalized tags differ from the saved ones; null when nothing changed. */
export function changedLabels(current: Record<string, string[]>, draft: Record<string, string[]>, vocabulary: TagUsage[] = []) {
  const entries = Object.entries(draft)
    .map(([name, labels]) => [name, normalizeLabels(labels, vocabulary)] as const)
    .filter(([name, labels]) => labels.join('\n') !== normalizeLabels(current[name] || [], vocabulary).join('\n'))
  return entries.length ? Object.fromEntries(entries) as Record<string, string[]> : null
}
