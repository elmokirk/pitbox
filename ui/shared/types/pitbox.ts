export interface RegistrySkill {
  name: string
  author?: string
  description?: string
  version?: string
  lifecycle?: string
  enabled?: boolean
  category?: string
  bundle?: string | null
  artifact_type?: string
  path?: string
  installed_in?: string[]
  layer?: string | null
  origin?: string | null
  origin_tool?: string | null
  author_handle?: string | null
  declared_author?: string
  source_owner?: string
  prefix?: string
  changed_at?: string
  ingested_at?: string
  labels?: string[]
  publication?: string
  /** ISO time the Skill entered the workspace (ingest/adopt). */
  added?: string | null
  updated?: string | null
  updated_by?: string | null
  origin_url?: string | null
  /** Opaque Source key (`github:owner/repo`, `folder:…`, `archive:…`, `installed:…`, `agent:…`, `legacy:…`); never a local path. */
  source_id?: string
  /** Display name of the Source, derived at read time; never a local path. */
  source_label?: string
  /** Pack names, joined in the UI from /api/packs. */
  packs?: string[]
  /** High scan findings of an Inbox root (whole Bundle), read by the UI server; absent for other Skills. */
  high_findings?: number
}

export interface ScanFinding { severity: 'high' | 'medium' | 'low'; rule: string; message: string; file: string; line: number }
// The live read-only scan shown on the Skill page; `error` replaces summary and findings when the scanner cannot run.
export type SkillScan = { summary: { high: number; medium: number; low: number }; findings: ScanFinding[]; truncated?: boolean } | { error: string }

export interface TagUsage { label: string; count: number }
export interface SkillLoadFailures { total: number; items: Array<{ name: string; path: string; code: string; message: string }>; truncated: boolean }
interface WorkspaceReadNotice { operation_running?: boolean }
export interface RegistryResponse extends WorkspaceReadNotice { generated?: string; stale?: boolean; /** Inbox finding counts are still being scanned; ask again shortly. */ findings_pending?: boolean; skills: RegistrySkill[]; load_failures?: SkillLoadFailures; tag_vocabulary?: TagUsage[]; workspace?: { name: string; skillCount: number } }
export interface SearchResponse extends WorkspaceReadNotice { query: string; results: Array<{ name: string; description: string; score: number }> }
export interface SkillDetail extends RegistrySkill { upstream_path?: string; skill_md: string; scan?: SkillScan; trigger_name?: string; summary?: string; source_url?: string }

export interface StorageGroup { id: string; label: string; destination: string; members: string[] }

export interface AuditSkill {
  name: string
  status: string
  targets?: Record<string, {
    kind: string; linked_to?: string
    state?: 'linked' | 'in_sync' | 'older_copy' | 'differs' | 'diverged' | 'changed' | 'broken' | 'invalid' | 'missing'
      | 'not_installed' | 'foreign'
    reason?: string | null; changed_files?: number | null; comparison_incomplete?: boolean
    installed_version?: string | null; registry_version?: string | null
    drift?: { kind?: string; direction?: string; installed_version?: string | null; content_changed?: boolean } | null
    visible_to?: string[]
  }>
  kind: Record<string, string>
  also_visible_to?: string[]
  present?: string[]
  realpaths?: string[]
  copies?: Array<{ path: string; tool: string }>
  registry?: { lifecycle?: string | null; version?: string | null; path?: string | null; targets?: string[] | null }
  drift?: { direction?: string; kind?: string; reason?: string; installed_version?: string | null; content_changed?: boolean } | null
}
export interface AuditResponse extends WorkspaceReadNotice {
  install_targets?: Array<{ id: string; label: string; destination: string; available: boolean; visible_to: string[]; linked_to?: string }>
  storage_groups?: StorageGroup[]
  generated?: string
  stale?: boolean
  skills: AuditSkill[]
  harnesses?: { per_skill_counts?: Record<string, number>; absent_dirs?: string[] }
  counts?: Record<string, number>
  drift_counts?: Record<string, number>
}

export interface RawItem { name: string; size: number; isDir: boolean; importedAs?: string[] }
export interface RequestSummary { id: string; skill: string; action: string; source?: string; targets?: string[]; reason?: string; requested_at?: string; requested_by?: string; status?: string; decided_at?: string; completed?: boolean }
export interface RequestsResponse { pending: RequestSummary[]; decided?: RequestSummary[] }
export interface PackPublished { host: string; repo: string; visibility: 'private' | 'public'; commit: string; at: string }
export interface Pack { name: string; id?: string; description?: string; members: string[]; published?: PackPublished }
export interface PacksResponse extends WorkspaceReadNotice { packs: Pack[]; revision: string | number }

export type ActionIntent =
  | { kind: 'edit'; name: string; file: string; content: string }
  | { kind: 'editDescription'; name: string; description: string }
  | { kind: 'manageInstall' | 'manageRemove'; names: string[]; targets: string[]; activateFirst?: true }
  | { kind: 'adoptAll' }
  | { kind: 'adoptSelected'; sourceIds: string[]; acceptFindings?: boolean }
  | { kind: 'updateAll' }
  | { kind: 'replaceDivergent'; name: string; target: string }
  | { kind: 'sync'; names: string[]; targets: string[] }
  | { kind: 'deactivate'; names: string[] }
  | { kind: 'remove'; names: string[] }
  | { kind: 'unsync'; name: string; target: string }
  | { kind: 'activate'; name: string }
  | { kind: 'activateBatch' } & ({ names: string[]; acceptFindings?: true } | { inbox: 'all' })
  | { kind: 'editLabels'; labels: Record<string, string[]> }
  | { kind: 'ingest'; source: string; skill?: string; rename?: string; acceptFindings?: boolean }
  | { kind: 'keepInstalled'; name: string; path: string }
  | { kind: 'adopt'; name: string; path?: string }
  | { kind: 'requestDecision'; id: string; decision: 'approve' | 'deny'; answers?: string[]; reason?: string; acceptFindings?: true }
  | { kind: 'packCreate' | 'packUpdate' | 'packDelete'; name: string; description?: string; members?: string[] }
  | { kind: 'packExport'; name: string; repo: string }
  | { kind: 'packPublish'; name: string; repo: string; visibility: 'private' | 'public' }

export type ActionPhase = 'idle' | 'editing' | 'previewing' | 'ready' | 'executing' | 'finished' | 'failed'

export interface ActionPreview { blocked?: boolean; plan: unknown[]; warnings: unknown[]; plan_ref: string; intent: ActionIntent; requested_mode?: string; invocation?: string[]; scan?: SkillScan; previous_targets?: string[]; adoption?: { adoptable: number; skipped: Array<{ name: string; reason: string }>; remaining: number } }
export interface UpdateCheckSummary { inbox_excluded?: number; total: number; checked: number; repos: string[]; errors: Array<{ code?: string; message: string }> }
export interface ActionPreview { update?: UpdateCheckSummary; activation?: { eligible: number; blocked: number } }
export interface ActionPreview { items?: unknown[]; conflicts?: import('../importConflicts').ImportConflicts }
export interface UpdateCheckRow { type?: string; target: string; source?: string; from_version?: string; changed?: boolean; added_files?: number; changed_files?: number; removed_files?: number; scan?: SkillScan; resync_backups?: Array<{ target: string; backup_dir: string | null }> }
export interface ActionReceipt { actions: unknown[]; warnings: unknown[]; errors: unknown[]; data?: Record<string, unknown> }

export interface DiffFile {
  path: string
  status: 'same' | 'added' | 'removed' | 'changed'
  mtime_workspace?: string | null
  mtime_compared?: string | null
  lines_added?: number | null
  lines_removed?: number | null
  hunks?: string[]
  binary?: boolean
  line_endings_differ?: boolean
  hunks_truncated?: boolean
  note?: string
}
export interface CopyDiff {
  skill: string
  workspace: { path: string | null }
  compared: { path?: string; target?: string; request?: string }
  counts: { added: number; removed: number; changed: number; same: number }
  total_changed_lines: number
  newer: 'workspace' | 'compared' | null
  truncated?: boolean
  hunks_omitted?: boolean
  files: DiffFile[]
}

export interface DoctorResponse {
  checks: Array<{ id: string; status: 'pass' | 'info' | 'warn' | 'fail'; message: string; hint: string; command?: string }>
  counts: { pass: number; info: number; warn: number; fail: number }
  generated: string
}

export type OperationInstallation = { skill: string; target: string }

export interface WorkspaceOperation {
  id: string
  kind: string
  label: string
  source?: 'ui' | 'cli'
  started_at?: string
  status: 'running' | 'succeeded' | 'partial' | 'failed' | 'interrupted' | 'cancelled'
  done: number
  processed?: number
  total: number
  done_items: string[]
  eta_seconds: number | null
  current_item: string | null
  recovery_command?: string | null
  recovery_hint?: string
  cancel_requested?: boolean
  planned_items?: string[]
  remaining_items?: string[]
  completed_installations?: OperationInstallation[]
  remaining_installations?: OperationInstallation[]
  skipped_items?: string[]
  planned_targets?: string[]
  errors?: Array<{ skill?: string; source?: string; code: string; message: string; hint: string }>
}

export const operationFailureStatuses = new Set<WorkspaceOperation['status']>(['partial', 'failed'])
