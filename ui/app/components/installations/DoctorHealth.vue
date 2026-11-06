<script setup lang="ts">
import { computed } from 'vue'
import { useCopy } from '../../composables/view/useCopy'
import type { DoctorResponse } from '#shared/types/pitbox'
const props = defineProps<{ installations?: string; data: DoctorResponse | null | undefined; pending: boolean; error: { message: string } | null | undefined }>()
defineEmits<{ recheck: [] }>()
const { copied, copyError, copy } = useCopy('Clipboard unavailable. Select and copy the command.')
const checks = computed(() => props.data?.checks.filter(check => check.status !== 'info') || [])
const notes = computed(() => props.data?.checks.filter(check => check.status === 'info') || [])
const summary = computed(() => {
  if (!props.data) return ''
  const { warn, fail } = props.data.counts
  return warn || fail ? `Setup checks: ${[warn ? `${warn} warning${warn === 1 ? '' : 's'}` : '', fail ? `${fail} failure${fail === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ')}` : 'Setup checks: all passed'
})
</script>
<template>
  <section aria-label="Setup checks" class="border border-default rounded-lg p-4 mb-5">
    <p v-if="pending" role="status" class="text-sm text-muted">Checking setup...</p>
    <p v-if="error" role="alert">Setup checks unavailable: {{ error.message }}. Re-check after checking the CLI.</p>
    <template v-if="data">
      <p role="status"><UBadge :color="data.counts.fail ? 'error' : data.counts.warn ? 'warning' : 'success'">{{ summary }}</UBadge></p>
      <p v-if="installations" class="mt-3 text-sm">Installations: {{ installations }}, <a href="#installation-findings" class="underline">see below</a>.</p>
      <details class="mt-3 text-sm">
        <summary>Show all checks ({{ data.counts.pass }} passed)</summary>
        <ul class="grid gap-3 mt-3">
          <li v-for="check in checks" :key="check.id">
            <UBadge :color="check.status === 'fail' ? 'error' : check.status === 'warn' ? 'warning' : 'success'">{{ check.status === 'fail' ? 'Failure' : check.status === 'warn' ? 'Warning' : 'Passed' }}</UBadge>
            <p class="break-words">{{ check.message }}</p><p class="text-muted break-words">{{ check.hint }}</p>
            <div v-if="check.command" class="sb-action-row">
              <code class="sb-code break-all">{{ check.command }}</code>
              <UButton color="neutral" variant="outline" size="sm" :label="copied === check.id ? 'Copied' : `Copy command for ${check.id}`" icon="i-lucide-clipboard-copy" @click="copy(check.command, check.id)" />
            </div>
          </li>
        </ul>
      </details>
      <details v-if="notes.length" class="mt-3 text-sm">
        <summary>Show {{ data.counts.info }} {{ data.counts.info === 1 ? 'note' : 'notes' }}</summary>
        <ul class="grid gap-3 mt-3"><li v-for="check in notes" :key="check.id"><p class="break-words">{{ check.message }}</p><p class="text-muted break-words">{{ check.hint }}</p><div v-if="check.command" class="sb-action-row">
              <code class="sb-code break-all">{{ check.command }}</code>
              <UButton color="neutral" variant="outline" size="sm" :label="copied === check.id ? 'Copied' : `Copy command for ${check.id}`" icon="i-lucide-clipboard-copy" @click="copy(check.command, check.id)" />
            </div></li></ul>
      </details>
    </template>
    <p v-if="copyError" role="alert" class="mt-3">{{ copyError }}</p>
    <div class="sb-action-row"><UButton label="Re-check" color="neutral" variant="outline" :loading="pending" :disabled="pending" @click="$emit('recheck')" /></div>
  </section>
</template>
