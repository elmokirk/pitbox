import type { AdoptionUnit } from "#shared/types/adoption";
export function importStatus(unit: AdoptionUnit) {
  if (
    unit.sources.length &&
    unit.sources.every(
      (s) =>
        s.source_id &&
        !s.errors.length &&
        s.conflicts.length &&
        s.conflicts.every(
          (c) => c.code === "registry-collision" && c.role === "root",
        ),
    )
  )
    return "Already in workspace";
  if (
    !unit.sources.length ||
    unit.sources.some(
      (s) => !s.source_id || s.errors.length || s.conflicts.length,
    )
  )
    return "Blocked";
  return unit.divergent ? "Needs decision" : "Ready";
}
export function filterImportUnits(
  units: AdoptionUnit[],
  search: string,
  status: string,
  sort: string,
) {
  return units
    .filter(
      (u) =>
        u.name.toLowerCase().includes(search.toLowerCase()) &&
        (status === "All" || importStatus(u) === status),
    )
    .sort(
      (a, b) =>
        (sort === "status"
          ? importStatus(a).localeCompare(importStatus(b))
          : 0) || a.name.localeCompare(b.name),
    );
}

export const SOURCE_ERRORS: Record<string, string> = {
  'ENOENT': 'Source is missing: restore the installed folder and reload',
  'EACCES': 'Source access denied: grant read access and reload',
  'EPERM': 'Source access denied: grant read access and reload',
  'ENOTDIR': 'Source is not a directory: replace it with a Skill folder and reload',
  'source-changed': 'Source changed during review: reload and check the current copy',
  'candidate-review-failed': 'Source review failed: inspect the Skill files and reload',
  'unsupported-entry': 'Unsupported source entry: replace links with regular files',

  "invalid-frontmatter":
    "Invalid Skill header: add a valid name and non-empty description",
  "invalid-name":
    "Invalid Skill name: use lowercase letters, digits and single hyphens",
  "duplicate-unit-name":
    "Duplicate Skill name inside this bundle: give each member a unique name",
  "source-unreadable": "Source cannot be read: check file access",
  "unavailable-source":
    "Source is unavailable: restore the installed folder and reload",
  "invalid-source":
    "Invalid source: replace unsupported entries with regular files",
};
export function sourceError(error: { code: string; message: string }) {
  return (
    SOURCE_ERRORS[error.code] ||
    "Source could not be checked: inspect the source files and reload"
  );
}
export function reviewStatus(
  unit: AdoptionUnit,
  choice?: string,
  high = false,
) {
  const status = importStatus(unit);
  if (status === "Blocked" || status === "Already in workspace") return status;
  if (high) return "High";
  if (status === "Needs decision" && choice)
    return `Decided · Copy ${unit.sources.findIndex((s) => s.source_id === choice) + 1}`;
  return status;
}
export function importDifference(unit: AdoptionUnit) {
  if (
    !unit.sources.length ||
    unit.sources.some((s) => !s.source_id || s.errors.length)
  )
    return `${unit.sources.flatMap((s) => s.errors.map(sourceError)).join("; ") || "Unreadable or unsupported source"}. Fix the source files, then reload.`;
  if (
    unit.sources.some((s) =>
      s.conflicts.some((c) => c.code === "registry-collision"),
    )
  )
    return "A Skill with this name already exists in your workspace";
  if (unit.sources.some((s) => s.conflicts.length))
    return `Duplicate name: ${[...new Set(unit.sources.flatMap((s) => s.conflicts.map((c) => c.name)))].join(", ")}. Rename the duplicate root or member, then reload.`;
  return unit.divergent
    ? unit.difference
    : unit.sources.length > 1
      ? "Same content"
      : "One copy";
}
