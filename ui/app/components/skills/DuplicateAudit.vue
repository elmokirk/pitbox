<script setup lang="ts">
import LoadingSkeleton from '../LoadingSkeleton.vue'
interface SkillEvidence { name: string; author: string; layer: string | null; path: string }
interface DuplicateReport {
  exact: Array<{ digest: string; skills: SkillEvidence[] }>
  shared_sources: Array<{ origin_url: string; origin_ref: string | null; skills: string[] }>
  scanned: number
  warnings: Array<{ type: string; message: string }>
}
const { data, pending, error, execute, refresh } = useLazyFetch<DuplicateReport>('/api/duplicate-audit', { key: 'duplicate-audit', immediate: false })
</script>

<template>
  <section class="duplicate-audit" aria-label="Exact duplicate audit">
    <div class="audit-heading"><UBadge color="neutral">Read-only audit</UBadge><UButton :loading="pending" :label="data ? 'Run audit again' : 'Find duplicates'" @click="execute()" /></div>
    <p>Only identical normalized Skill content and references are candidates. A shared upstream source alone is not a duplicate. Nothing is removed.</p>
    <LoadingSkeleton v-if="pending" label="Checking Skill content" :rows="4" />
    <p v-if="error" role="alert">Audit unavailable. <UButton color="neutral" variant="link" label="Retry" @click="refresh()" /></p>
    <template v-else-if="data">
      <p>{{ data.scanned }} Skills checked · {{ data.exact.length }} exact candidate groups · {{ data.shared_sources.length }} shared source groups</p>
      <ul v-if="data.exact.length"><li v-for="group in data.exact" :key="group.digest"><strong>Same normalized content</strong> · <NuxtLink v-for="skill in group.skills" :key="skill.name" :to="`/skills/${encodeURIComponent(skill.name)}`">{{ skill.name }} ({{ skill.author }}) </NuxtLink><small>SHA-256 {{ group.digest }}</small></li></ul>
      <p v-else>No exact duplicate candidates in this scan.</p>
      <details v-if="data.shared_sources.length"><summary>Shared origins (review only)</summary><ul><li v-for="source in data.shared_sources" :key="`${source.origin_url}:${source.origin_ref}`">{{ source.origin_url }} · {{ source.skills.join(', ') }}</li></ul></details>
      <p v-for="warning in data.warnings" :key="warning.message" role="alert">Not scanned: {{ warning.message }}</p>
    </template>
  </section>
</template>

<style scoped>
.duplicate-audit { display: grid; gap: 14px; font-size: 13px; }
.audit-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.duplicate-audit li { margin: 10px 0; overflow-wrap: anywhere; }
.duplicate-audit a { color: var(--sb-signal); margin-right: 10px; }
.duplicate-audit small { display: block; color: var(--sb-muted); }
</style>
