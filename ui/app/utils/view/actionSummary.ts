import type { ActionIntent, ActionReceipt } from '#shared/types/pitbox'
import { batchStatus } from '#shared/actionError'

type SummaryKind = ActionIntent['kind'] | 'manage'
export const resultTitles: Record<SummaryKind, string> = {
  edit: 'Edit results', editDescription: 'Edit results', editLabels: 'Tag edit results',
  manageInstall: 'Installation results', manageRemove: 'Removal results', manage: 'Agent change results',
  adoptAll: 'Import results', adoptSelected: 'Import results', ingest: 'Import results', adopt: 'Import results',
  updateAll: 'Update results', keepInstalled: 'Update results',
  sync: 'Installation results', replaceDivergent: 'Installation results', unsync: 'Removal results',
  activate: 'Activation results', activateBatch: 'Activation results', deactivate: 'Deactivation results', remove: 'Removal results',
  requestDecision: 'Request decision results',
  packCreate: 'Pack creation results', packUpdate: 'Pack update results', packDelete: 'Pack removal results',
  packExport: 'Pack export results', packPublish: 'Pack publish results',
}
const summaries: Partial<Record<SummaryKind, readonly [string, string, string]>> = {
  updateAll: ['All Skills were updated', 'Some Skills were updated', 'No Skills were updated'],
  activate: ['All Skills were activated', 'Some Skills were activated', 'No Skills were activated'],
  sync: ['All installations completed', 'Some installations completed', 'No installations completed'],
  unsync: ['All removals completed', 'Some removals completed', 'No removals completed'],
  deactivate: ['All Skills were turned off', 'Some Skills were turned off', 'No Skills were turned off'],
  remove: ['All Skills were removed', 'Some Skills were removed', 'No Skills were removed'],
  manage: ['All agent changes completed', 'Some agent changes completed', 'No agent changes completed']
}

export function actionSummary(receipts: readonly ActionReceipt[], kind?: SummaryKind) {
  if (receipts.some(receipt => receipt.data?.cancelled === true)) {
    if (receipts.some(receipt => receipt.errors.length)) {
      return { text: 'Stopped with errors', color: receipts.some(receipt => receipt.actions.length) ? 'warning' : 'error' } as const
    }
    return { text: kind === 'updateAll' ? 'Update cancelled' : 'Operation cancelled', color: 'warning' } as const
  }
  const items = receipts.flatMap(receipt => Array.isArray(receipt.data?.items) ? receipt.data.items : [])
  const succeeded = items.filter(item => item?.status === batchStatus.succeeded).length
  const attention = items.filter(item => item?.status === batchStatus.failed || item?.status === batchStatus.skipped).length
  if (!succeeded && !attention) return null
  const summaryKind = kind === 'activateBatch' ? 'activate' : kind
  const [all, some, none] = (summaryKind && summaries[summaryKind]) || ['All items completed', 'Some items completed', 'No items completed']
  if (!attention) return { text: all, color: 'success' } as const
  const remaining = `${attention} ${attention === 1 ? 'needs' : 'need'} attention`
  const text = succeeded && kind === 'activateBatch'
    ? `${succeeded} activated, ${remaining}`
    : `${succeeded ? some : none}. ${remaining}.`
  return succeeded ? { text, color: 'warning' } as const : { text, color: 'error' } as const
}
