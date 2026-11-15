<script setup lang="ts">
import LoadingSkeleton from '../LoadingSkeleton.vue'
import { useFeedback } from '../../composables/useFeedback'
const feedback = useFeedback()
import type { AgentClient, ProbeResult } from '../../../server/utils/agentConnection'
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
const error = ref('')
const { copied, copyError, copy, reset: resetCopy } = useCopy('Clipboard unavailable. Select and copy the command text below.')
const selected = computed(() => setup.value?.clients[client.value])
watch(client, resetCopy)
watch(open, async value => {
  if (!value || setup.value || loading.value) return
  loading.value = true
  error.value = ''
  try { setup.value = await $fetch<Setup>('/api/agents/setup', { timeout: 6000 }) }
  catch (cause) { error.value = feedback.failure('Load connection instructions', cause) }
  finally { loading.value = false }
}, { immediate: true })
async function probe() {
  busy.value = true
  result.value = undefined
  error.value = ''
  try { result.value = await $fetch<ProbeResult>('/api/agents/probe', { method: 'POST', body: {}, timeout: 6500 }) }
  catch (cause) { error.value = feedback.failure('Check connection', cause) }
  finally { busy.value = false }
}
</script>

<template>
  <UModal v-model:open="open" title="Connect your agent" description="Let your agent find Skills and ask you to approve changes in Pitbox.">
    <template #body>
      <div class="grid gap-4">
        <p class="text-sm">Install the command with <code>npm install -g pitbox</code>, or run <code>npm link</code> in a checkout.</p>
        <div class="text-sm">
          <p>Native plugins: <a :href="documentationLink('install-plugins')" target="_blank" rel="noopener noreferrer" class="underline">installation guide</a>.</p>
          <div class="flex flex-wrap items-center gap-3 mt-2">
            <AgentTargetLabel v-for="target in ['claude-code', 'codex', 'pi', 'opencode', 'hermes']" :key="target" :target="target" />
          </div>
        </div>
        <AgentTargetSelect v-model="client" :items="clients" aria-label="Agent client" class="w-full" />
        <LoadingSkeleton v-if="loading" label="Loading connect instructions" :rows="4" />
        <template v-if="selected">
          <div class="grid gap-2">
            <p class="text-sm">Copy this command to preview the connection in your terminal.</p>
            <div class="flex items-center gap-2 flex-wrap">
              <code class="sb-code px-3 py-2 rounded-lg bg-muted break-all">{{ selected.oneLiner }}</code>
              <UButton :label="copied === 'one' ? 'Copied' : 'Copy command'" icon="i-lucide-clipboard-copy" @click="copy(selected.oneLiner, 'one')" />
            </div>
            <details class="text-sm text-muted"><summary>Terminal setup and confirmation</summary><p class="mt-2">Run the preview in your client project. It writes nothing; paths are resolved locally.</p>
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
            <p>Any MCP client that supports stdio can use this local configuration. It uses the installed server path and PITBOX_ROOT for this workspace; adapt the surrounding config keys to your client. For a remote host, use SSH as described in the guide above.</p>
            <pre v-if="setup" class="sb-code overflow-auto rounded-lg bg-muted p-3" tabindex="0" aria-label="Generic stdio MCP configuration">{{ setup.genericStdioJson }}</pre>
          </div>
        </details>
        <div role="status" aria-live="polite" class="text-sm">
          <p>{{ result?.server === 'ready' ? `Server ready · ${result.toolCount} tools advertised` : result?.server === 'blocked' ? 'Server check blocked' : 'Server not checked' }}</p>
          <p v-if="result?.reason">{{ result.reason }}</p>
          <p>Client connection: unknown. Verify Pitbox in your client’s MCP status.</p>
        </div>
        <p v-if="error || copyError" role="alert" class="text-sm">{{ error || copyError }}</p>
      </div>
    </template>
    <template #footer>
      <UButton color="neutral" variant="outline" label="Close" @click="open = false" />
      <UButton label="Check local server" :loading="busy" :disabled="busy || !setup" @click="probe" />
    </template>
  </UModal>
</template>
