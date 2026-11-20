const FINDING_RULES: Record<string, string> = {
  'shell-pipe': 'Remote script piped to a shell',
  'hidden-unicode': 'Hidden text characters',
  'destructive-command': 'Destructive command',
  'credential-path': 'Credential file access',
  'prompt-injection': 'Instructions overriding agent rules',
  'secret': 'Possible secret',
  'executable-file': 'Executable file',
  'unscanned': 'Content not checked',
  'network-call': 'Network request',

  "remote-shell": "Remote script piped to a shell",
  "curl-pipe-shell": "Remote script piped to a shell",
  shell: "Shell command",
};
export function findingReason(finding: any) {
  const label =
    FINDING_RULES[finding.rule] || finding.rule || "Known pattern finding";
  return label;
}
export interface ImportRow {
  name: string;
  status: string;
  reason: string;
  summary: Record<string, number>;
  findings: any[];
}
export function adoptionRows(
  source: any[],
  skipped: Array<{ name: string; reason: string }>,
  finished = false,
): ImportRow[] {
  return [
    ...source
      .filter((r) => !r.type || r.type === "adopt")
      .map((r) => {
        const summary: Record<string, number> = { high: 0, medium: 0, low: 0 },
          findings: any[] = [],
          affected: string[] = [];
        function collect(node: any) {
          for (const level of ["high", "medium", "low"])
            summary[level] =
              (summary[level] || 0) + (node.scan?.summary?.[level] || 0);
          if (node.scan?.summary?.high)
            affected.push(node.name || node.target || r.target);
          for (const finding of node.scan?.findings || []) {
            const duplicate = findings.some(
              (previous) =>
                (previous.member === (node === r ? undefined : node.name || node.target) || node !== r && previous.member === undefined && previous.file?.endsWith(`/${node.name}/${finding.file}`)) && previous.rule === finding.rule &&
                previous.line === finding.line &&
                previous.severity === finding.severity &&
                previous.message === finding.message &&
                (previous.file === finding.file ||
                  previous.file?.endsWith(`/${node.name}/${finding.file}`)),
            );
            if (duplicate && node !== r) {
              const previous = findings.find(f => f.rule === finding.rule && f.line === finding.line);
              if (previous) previous.member = node.name || node.target;
            }
            if (duplicate)
              summary[finding.severity] = Math.max(
                0,
                (summary[finding.severity] || 0) - 1,
              );
            else findings.push({ ...finding, member: node === r ? undefined : node.name || node.target });
          }
          if (Array.isArray(node.members)) node.members.forEach(collect);
        }
        collect(r);
        const grouped: any[] = [];
        for (const finding of findings) {
          const previous = grouped.find(f => f.member === finding.member && findingReason(f) === findingReason(finding) && f.severity === finding.severity && (f.excerpt || f.message) === (finding.excerpt || finding.message));
          if (previous) { previous.count++; if (finding.member) previous.member = finding.member; }
          else grouped.push({ ...finding, count: 1 });
        }
        return {
          name: String(r.target || r.name || "Skill"),
          status:
            r.error || summary.high
              ? "Blocked"
              : finished
                ? "Added"
                : "Will be added",
          reason: String(
            r.error ||
              (summary.high
                ? findings
                    .filter((f) => f.severity === "high")
                    .map(findingReason).filter((value, index, values) => values.indexOf(value) === index)
                    .join("; ") || `High finding: ${affected.join(", ")}`
                : ""),
          ),
          summary,
          findings: grouped,
        };
      }),
    ...skipped.map((r) => ({
      name: r.name,
      status: "Left out",
      reason:
        r.reason === "not-selected"
          ? "Left out (not selected)"
          : r.reason.replaceAll("-", " "),
      summary: {},
      findings: [],
    })),
  ];
}
export function adoptionBuckets(rows: ImportRow[]) {
  return Object.fromEntries(
    [
      "Added",
      "Outcome unknown",
      "Will be added",
      "Left out",
      "Blocked",
      "Already in workspace",
    ].map((status) => [status, rows.filter((r) => r.status === status).length]),
  );
}
