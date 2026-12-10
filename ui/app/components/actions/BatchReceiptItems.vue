<script setup lang="ts">
import ActionErrorDetails from './ActionErrorDetails.vue'
import InstallStateLabel from '../brand/InstallStateLabel.vue'
import { brandFor } from '../../utils/agentBrands'
import LifecycleBadge from '../LifecycleBadge.vue'
import { batchStatus, type BatchStatus } from '#shared/actionError'

defineProps<{ items: unknown[]; activation?: boolean }>()

type Item = {
  skill?: string; source?: string; target?: string
  status: BatchStatus | 'not-run'
  error?: { code: string; message: string; hint: string }
}

function receiptItem(value: unknown): value is Item {
  return !!value && typeof value === 'object' && 'status' in value && typeof value.status === 'string' && (value.status === 'not-run' || Object.hasOwn(batchStatus, value.status))
}
</script>

<template>
  <ul v-if="items.length" class="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 gap-y-3" aria-label="Item results">
    <li v-for="(item, index) in items.filter(receiptItem)" :key="index" class="col-span-full grid grid-cols-subgrid items-center border-b border-[var(--sb-line)] py-3.5" data-testid="batch-receipt-item">
      <strong class="col-start-1 break-all">{{ item.skill || item.source }}</strong>
      <div v-if="item.target" class="col-start-2"><InstallStateLabel :chip="{ harness: item.target, state: item.status === 'succeeded' ? 'in_sync' : 'unknown', text: brandFor(item.target).label }" /></div>
      <div class="col-start-3 justify-self-end">
        <LifecycleBadge v-if="activation && item.status === 'succeeded'" lifecycle="active" />
        <LifecycleBadge v-else :outcome="item.status === 'not-run' ? 'skipped' : item.status" :not-run="item.status === 'not-run' || item.error?.code === 'not-run'" />
      </div>
      <ActionErrorDetails v-if="item.error" :error="item.error" class="col-span-full pl-4" />
    </li>
  </ul>
</template>
