<script setup lang="ts">
import { computed } from 'vue'
import { useFeedback } from '../../composables/useFeedback'
import { packExportCommand, packAgentPrompt } from '../../utils/packSharing'
const props = defineProps<{ name: string; members: string[] }>()
const emit = defineEmits<{ install: [] }>()
const feedback = useFeedback()
const command = computed(() => packExportCommand(props.name))
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); feedback.success('Copied', 'Review and replace the placeholders before running it.') }
  catch (cause) { feedback.failure('Copy Pack instructions', cause) }
}
</script>
<template>
  <section class="sb-notice mt-4">
    <p>Pack "{{ name }}" saves {{ members.length }} Skills as a reusable selection for a task, team or project. Saving membership does not install them.</p>
    <UButton label="Install this Pack in agents" class="my-3" @click="emit('install')" />
    <h3>Share as repository</h3>
    <code class="block break-all mt-2">{{ command }}</code>
    <div class="sb-action-row"><UButton label="Copy command" icon="i-lucide-copy" variant="link" @click="copy(command)" /><UButton label="Copy agent prompt" icon="i-lucide-copy" variant="link" @click="copy(packAgentPrompt(name))" /></div>
    <p class="text-sm text-muted mt-2">Publishing straight from Pitbox comes in v0.2.</p>
  </section>
</template>
