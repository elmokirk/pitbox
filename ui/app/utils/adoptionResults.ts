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
const HIGH_RISKS: Record<string, string> = {
  'prompt-injection': 'Once activated, the flagged instructions could make an agent ignore its rules.',
  'destructive-command': 'The flagged commands could delete files or overwrite data.',
  'shell-pipe': 'The flagged commands could run code downloaded from a remote source.',
  'hidden-unicode': 'Hidden characters could disguise instructions.',
  'credential-path': 'The flagged instructions could access credential files.',
  secret: 'The flagged content could expose a secret.',
};
export function highRiskSummary(findings: Array<{ rule?: string }>) {
  return [...new Set(findings.map(finding =>
    HIGH_RISKS[finding.rule || ''] || 'Review the flagged content before activating the Skill.'))].join(' ');
}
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
  acceptedHigh?: boolean;
}
export function adoptionRows(
  source: any[],
  skipped: Array<{ name: string; reason: string }>,
  finished = false,
  acceptsHigh = false,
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
            const duplicate = findings.find(
              (previous) =>
                (previous.member === (node === r ? undefined : node.name || node.target) || node !== r && previous.member === undefined && previous.file?.endsWith(`/${node.name}/${finding.file}`)) && previous.rule === finding.rule &&
                previous.line === finding.line &&
                previous.severity === finding.severity &&
                previous.message === finding.message &&
                (previous.file === finding.file ||
                  previous.file?.endsWith(`/${node.name}/${finding.file}`)),
            );
            if (duplicate && node !== r) duplicate.member = node.name || node.target;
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
          const location = { file: finding.file, line: finding.line };
          if (previous) previous.locations.push(location);
          else grouped.push({ ...finding, locations: [location] });
        }
        return {
          name: String(r.target || r.name || "Skill"),
          status:
            r.error || (summary.high && !acceptsHigh)
              ? "Blocked"
              : finished
                ? "Added to Inbox"
                : summary.high ? "High findings" : "Will be added",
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
          ...(finished && r.accepted_high === true ? { acceptedHigh: true } : {}),
        };
      }),
    ...skipped.map((r) => ({
      name: r.name,
      status: finished && r.reason === 'already-governed' ? 'Already in workspace'
        : finished && ['invalid-source', 'name-conflict', 'candidate-review-failed'].includes(r.reason) ? 'Blocked'
        : finished && r.reason === 'not-run' ? 'Not added' : 'Left out',
      reason:
        r.reason === "not-selected"
          ? "Left out (not selected)"
          : r.reason === 'not-run' ? 'Import stopped before this Skill was added.'
          : r.reason === 'invalid-source' ? 'The installed copy could not be read or verified.'
          : r.reason.replaceAll("-", " "),
      summary: {},
      findings: [],
    })),
  ];
}
export function adoptionBuckets(rows: ImportRow[]) {
  return Object.fromEntries(
    [
      "Added to Inbox",
      "Outcome unknown",
      "Will be added",
      "Left out",
      "Blocked",
      "Already in workspace",
    ].map((status) => [status, rows.filter((r) => r.status === status).length]),
  );
}
