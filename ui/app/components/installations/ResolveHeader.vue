<script setup lang="ts">
import type { CopyDiff } from '#shared/types/pitbox'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
defineProps<{ diff: CopyDiff; locations: Array<{ tool: string; path: string }>; ungoverned?: boolean; hideTitle?: boolean }>()
</script>
<template>
  <header class="resolve-header">
    <h1 v-if="!hideTitle">{{ diff.skill }}</h1>
    <p v-if="ungoverned || !diff.workspace.path">Not in workspace yet</p>
    <p v-if="diff.workspace.path" class="destination-line text-sm text-muted">Workspace / base copy: <code class="block">{{ diff.workspace.path }}</code></p>
    <ul><li v-for="location in locations" :key="location.path"><AgentTargetLabel :target="location.tool" /><p class="destination-line text-sm text-muted"><code>{{ location.path }}</code></p></li></ul>
    <p>{{ diff.newer === 'workspace' ? 'Workspace / base copy is newer' : diff.newer === 'compared' ? 'Compared copy is newer' : 'Same or unknown modification time' }} (by file modification time, not version ancestry).</p>
    <p>{{ diff.counts.changed }} changed file{{ diff.counts.changed === 1 ? '' : 's' }}, {{ diff.counts.added }} added, {{ diff.counts.removed }} removed / {{ diff.total_changed_lines }} changed lines (known text only)</p>
    <details><summary>Last modified per file</summary><ul><li v-for="file in diff.files" :key="file.path">{{ file.path }}: workspace / base {{ file.mtime_workspace || 'unknown' }}, compared {{ file.mtime_compared || 'unknown' }}</li></ul></details>
  </header>
</template>
<style scoped>
.resolve-header { display: grid; gap: 12px; font-size: 14px; min-width: 0; }
h1 { font-size: 24px; font-weight: 600; }
code { white-space: normal; word-break: break-all; overflow-wrap: anywhere; font-family: var(--sb-font-data); }
li { margin: 6px 0; }
</style>
