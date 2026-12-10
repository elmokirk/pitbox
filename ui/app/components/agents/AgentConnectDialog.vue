<script setup lang="ts">
import LoadingSkeleton from '../LoadingSkeleton.vue'
import LoadingSpinner from '../LoadingSpinner.vue'
import StatusBadge from '../StatusBadge.vue'
import type { AgentClient, ConnectError, ProbeResult } from '../../../server/utils/agentConnection'
import { brandIconItems } from '../../utils/agentBrands'
import AgentTargetSelect from '../brand/AgentTargetSelect.vue'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import { documentationLink } from '../../utils/documentation'
import { useCopy } from '../../composables/view/useCopy'

const open = defineModel<boolean>('open', { required: true })
const client = ref<AgentClient>('codex')
const clients = brandIconItems<AgentClient>(['codex', 'opencode', 'claude-code'])
type Instructions = { client: AgentClient; label: string; oneLiner: string; applyCommand: string; agentPrompt: string; exampleFormat: 'TOML' | 'JSON'; exampleJson: string }
type Setup = { clients: Record<AgentClient, Instructions>; genericStdioJson: string }
const setup = ref<Setup>()
const busy = ref(false)
const loading = ref(false)
const result = ref<ProbeResult>()
const error = ref<ConnectError>()
const { copied, copyError, copy, reset: resetCopy } = useCopy('The browser could not copy the text.')
const issue = computed(() => error.value ?? (result.value?.server === 'blocked' ? result.value.error : undefined) ?? (copyError.value ? {
  code: 'agent-connect-clipboard', source: 'Clipboard', message: copyError.value, hint: 'Select the connection text and copy it manually.'
} : undefined))
const selected = computed(() => setup.value?.clients[client.value])
watch(client, resetCopy)
async function loadSetup() {
  if (setup.value || loading.value) return
  loading.value = true
  error.value = undefined
  try { setup.value = await $fetch<Setup>('/api/agents/setup', { timeout: 6000 }) }
  catch {
    error.value = { code: 'agent-connect-setup', source: 'Connection instructions', message: 'Pitbox could not load the setup instructions.', hint: 'Select Retry setup.' }
  }
  finally { loading.value = false }
}
watch(open, value => { if (value) void loadSetup() }, { immediate: true })
async function probe() {
  if (busy.value) return
  busy.value = true
  resetCopy()
  result.value = undefined
  error.value = undefined
  try {
    const response = await $fetch<ProbeResult>('/api/agents/probe', { method: 'POST', body: {}, timeout: 9000, ignoreResponseError: true })
    if (response?.server !== 'ready' && response?.server !== 'blocked') throw new Error('Invalid probe response')
    result.value = response
  }
  catch {
    error.value = { code: 'agent-probe-unavailable', source: 'Local Pitbox server', message: 'Pitbox could not complete the server check.', hint: 'Run pitbox doctor in your workspace, then check again.' }
  }
  finally { busy.value = false }
}
</script>

<template>
  <UModal v-model:open="open" :dismissible="!busy" :close="busy ? { disabled: true } : true" title="Connect your agent" description="Let your agent find Skills and ask you to approve changes in Pitbox.">
    <template #body>
      <LoadingSkeleton v-if="loading" label="Loading connect instructions" :rows="4" />
      <div v-else class="grid gap-4">
        <div class="text-sm">
          <p>Native plugins: <a :href="documentationLink('install-plugins')" target="_blank" rel="noopener noreferrer" class="underline">installation guide</a>.</p>
          <div class="flex flex-wrap items-center gap-3 mt-2">
            <AgentTargetLabel v-for="target in ['claude-code', 'codex', 'pi', 'opencode', 'hermes']" :key="target" :target="target" />
          </div>
        </div>
        <AgentTargetSelect v-model="client" :items="clients" v-if="setup" aria-label="Agent client" class="w-full" />
        <template v-if="selected">
          <div class="grid gap-2">
            <p class="text-sm">Copy this command to preview the connection in your terminal.</p>
            <div class="flex items-center gap-2 flex-wrap">
              <code class="sb-code px-3 py-2 rounded-lg bg-muted break-all">{{ selected.oneLiner }}</code>
              <UButton :label="copied === 'one' ? 'Copied' : 'Copy command'" icon="i-lucide-clipboard-copy" @click="copy(selected.oneLiner, 'one')" />
            </div>
            <details class="text-sm text-muted"><summary>Terminal setup and confirmation</summary><p class="mt-2">Run the preview in your Agent project. It writes nothing; paths are resolved locally.</p>
            <p class="text-sm text-muted">After reviewing the plan, apply explicitly: <code>{{ selected.applyCommand }}</code>. Existing conflicting registrations are not overwritten.</p></details>
          </div>
          <details class="text-sm">
            <summary>Agent prompt</summary>
            <div class="grid gap-2 mt-2">
              <p class="text-muted">Paste this into a coding agent session instead of a terminal:</p>
              <p class="sb-code p-3 rounded-lg bg-muted break-words">{{ selected.agentPrompt }}</p>
              <UButton color="neutral" variant="outline" size="sm" :label="copied === 'prompt' ? 'Copied' : 'Copy agent prompt'" class="w-fit" @click="copy(selected.agentPrompt, 'prompt')" />
            </div>
          </details>
          <details class="text-sm text-muted">
            <summary>Show example config ({{ selected.exampleFormat }})</summary>
            <p class="mt-2">The server script belongs to the installed Pitbox package; PITBOX_ROOT points to your workspace. The connect command resolves both paths locally.</p>
            <pre class="sb-code mt-2 overflow-auto rounded-lg bg-muted p-3" tabindex="0" aria-label="Generated MCP configuration example">{{ selected.exampleJson }}</pre>
          </details>
        </template>
        <details class="text-sm">
          <summary>Other agents and remote hosts</summary>
          <div class="grid gap-3 mt-3">
            <p><a :href="documentationLink('connect-hermes')" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 underline"><AgentTargetLabel target="hermes" /> connection guide</a>.</p>
            <p>Agents in Docker / containers or on a VPS: use <a :href="documentationLink('connect-remote-agents')" target="_blank" rel="noopener noreferrer" class="underline">the remote connection guide</a>. MCP stays stdio-only, reached over SSH with no open MCP port.</p>
            <p>Any MCP client that supports stdio can use this local configuration. Replace the package and workspace placeholders locally and adapt the configuration keys to your agent. For a remote host, use SSH as described in the guide above.</p>
            <pre v-if="setup" class="sb-code overflow-auto rounded-lg bg-muted p-3" tabindex="0" aria-label="Generic stdio MCP configuration">{{ setup.genericStdioJson }}</pre>
          </div>
        </details>
        <div role="status" aria-live="polite" class="grid justify-items-start gap-2 text-sm">
          <StatusBadge v-if="busy" color="info" icon=""><LoadingSpinner /> Checking local server</StatusBadge>
          <StatusBadge v-else-if="result?.server === 'ready'" color="success" icon="i-lucide-check">Server ready &middot; {{ result.toolCount }} tools advertised</StatusBadge>
          <StatusBadge v-else-if="result?.server === 'blocked'" color="error" icon="i-lucide-circle-alert">Server check blocked</StatusBadge>
          <StatusBadge v-else-if="error?.code === 'agent-probe-unavailable'" color="error" icon="i-lucide-circle-alert">Server check incomplete</StatusBadge>
          <StatusBadge v-else>Server not checked</StatusBadge>
          <StatusBadge>Agent connection unknown</StatusBadge>
          <p>Verify Pitbox in your agent&apos;s MCP status.</p>
        </div>
        <div v-if="issue" role="alert" class="grid gap-1 text-sm">
          <p><strong>{{ issue.source }}</strong> <code>{{ issue.code }}</code></p>
          <p>{{ issue.message }}</p>
          <p>{{ issue.hint }}</p>
        </div>
      </div>
    </template>
    <template #footer>
      <UButton color="neutral" variant="outline" :label="result && !busy ? 'Close' : 'Cancel'" :disabled="busy" @click="open = false" />
      <UButton v-if="!setup && !loading" label="Retry setup" @click="loadSetup" />
      <UButton v-else label="Check local server" :loading="busy" :disabled="busy || loading" @click="probe" />
    </template>
  </UModal>
</template>
