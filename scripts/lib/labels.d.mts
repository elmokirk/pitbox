export interface TagUsage { label: string; count: number }
export function labelKey(label: string): string
export function normalizeLabels(values: string[], vocabulary?: TagUsage[]): string[]
export function validateLabels(values: string[], vocabulary?: TagUsage[]): string[]
export function tagVocabulary(rows: { labels?: string[] }[]): TagUsage[]
