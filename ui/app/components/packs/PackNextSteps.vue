<script setup lang="ts">
import { computed, ref } from 'vue'
import { useFeedback } from '../../composables/useFeedback'
import { packAgentPrompt, validRepo } from '../../utils/packSharing'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
const props = defineProps<{ name: string; members: string[]; workspaceBlocked?: boolean; published?: { repo: string; visibility: 'private' | 'public' } }>()
const emit = defineEmits<{ install: []; export: [repo: string]; publish: [repo: string, visibility: 'private' | 'public'] }>()
const feedback = useFeedback()
const repo = ref(props.published?.repo || '')
// Private is the default for every publish; public needs an explicit choice.
const visibility = ref<'private' | 'public'>(props.published?.visibility || 'private')
const repoValid = computed(() => validRepo(repo.value.trim()))
const visibilityItems = [
  { value: 'private', label: 'Private', description: 'Only you and the people you invite on GitHub can read it.' },
  { value: 'public', label: 'Public', description: 'Anyone on the internet can read it.' }
]
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); feedback.success('Copied', 'Paste it into your agent.') }
  catch (cause) { feedback.failure('Copy Pack instructions', cause) }
}
</script>
<template>
  <section class="sb-notice mt-4">
    <p>Pack "{{ name }}" saves {{ members.length }} Skills as a reusable selection for a task, team or project. Saving membership does not install them.</p>
    <WorkspaceActionTooltip :blocked="!!workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton label="Install this Pack in agents" class="my-3" :disabled="operationBusy || workspaceBlocked" @click="emit('install')" /></WorkspaceActionTooltip>
    <h3>Share as repository</h3>
    <p class="text-sm text-muted mt-1">Own Skills are copied into the repository. Imported Skills are referenced and install from their Source. You review every step before anything is written or pushed.</p>
    <div class="publish-form mt-3">
      <UFormField label="GitHub repository" :error="repo && !repoValid ? 'Use owner/name, for example your-name/team-tools' : undefined">
        <UInput v-model="repo" placeholder="owner/name" class="w-full" aria-label="GitHub repository" />
      </UFormField>
      <UFormField label="Visibility">
        <URadioGroup v-model="visibility" :items="visibilityItems" aria-label="Repository visibility" />
      </UFormField>
      <UAlert v-if="visibility === 'public'" color="warning" variant="subtle" icon="i-lucide-globe" title="Public repository" description="Anyone can read the Skills in this Pack. Publish public only when every Skill may be shared." data-testid="public-warning" />
    </div>
    <div class="sb-action-row mt-3">
      <WorkspaceActionTooltip :blocked="!!workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton label="Publish to GitHub" icon="i-lucide-upload" :disabled="operationBusy || workspaceBlocked || !repoValid" @click="emit('publish', repo.trim(), visibility)" /></WorkspaceActionTooltip>
      <WorkspaceActionTooltip :blocked="!!workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton label="Export" icon="i-lucide-folder-output" color="neutral" variant="outline" :disabled="operationBusy || workspaceBlocked || !repoValid" @click="emit('export', repo.trim())" /></WorkspaceActionTooltip>
      <UButton label="Copy agent prompt" icon="i-lucide-copy" variant="link" @click="copy(packAgentPrompt(name))" />
    </div>
  </section>
</template>
<style scoped>
.publish-form { display: grid; gap: 12px; max-width: 32rem; }
</style>
