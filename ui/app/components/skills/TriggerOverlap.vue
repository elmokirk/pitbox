<script setup lang="ts">
import LoadingSkeleton from '../LoadingSkeleton.vue'
interface Conflict { a: string; b: string; score: number; sharedTokens: string[] }
interface AuditResponse { scope: { lifecycle: string; scanned: number; top: number }; conflicts: Conflict[] }

const props = defineProps<{ skill?: string; members?: string[]; pack?: boolean }>()
const { data, pending, error, refresh } = useLazyFetch<AuditResponse>('/api/trigger-audit', { key: 'trigger-audit' })
const matches = computed(() => {
  const members = new Set(props.members || [])
  return (data.value?.conflicts || []).filter(pair => props.skill
    ? pair.a === props.skill || pair.b === props.skill
    : members.has(pair.a) && members.has(pair.b))
})
</script>

<template>
  <section class="trigger-overlap" aria-labelledby="trigger-overlap-title">
    <h3 id="trigger-overlap-title">Similar descriptions</h3>
    <LoadingSkeleton v-if="pending" label="Checking for similar descriptions" :rows="3" />
    <p v-else-if="error" role="alert">Overlap hints unavailable. <UButton color="neutral" variant="link" label="Retry" @click="refresh()" /></p>
    <template v-else-if="data">
      <p v-if="!skill && (members?.length || 0) < 2" role="status">Choose at least two members to see possible overlaps.</p>
      <p v-else-if="!matches.length" role="status">{{ pack ? 'No two Skills in this Pack have similar descriptions, so agents are unlikely to confuse them.' : 'No similar descriptions found in this limited check. This does not test your coding agent.' }}</p>
      <template v-else>
      <p>These Skills have similar descriptions. Read both and clarify when each should be used.</p>
      <ul class="pairs">
        <li v-for="pair in matches" :key="`${pair.a}:${pair.b}`">
          <NuxtLink :to="`/skills/${encodeURIComponent(pair.a)}`">{{ pair.a }}</NuxtLink>
          ↔ <NuxtLink :to="`/skills/${encodeURIComponent(pair.b)}`">{{ pair.b }}</NuxtLink>
          <span> · text-overlap score {{ pair.score.toFixed(3) }} · shared words: {{ pair.sharedTokens.join(', ') || 'none listed' }}</span>
        </li>
      </ul>
      </template>
      <p v-if="pack" class="scope text-sm">Checks the most similar pairs by shared description words. It does not run your agents.</p>
      <details v-else class="scope"><summary>Check limits</summary>
        <p>Only the global top {{ data.scope.top }} pairs from {{ data.scope.scanned }} Skills are checked here, across all statuses. Similar pairs outside that list may be missed.</p>
        <p>The numbers compare shared description words. They do not test which Skill your coding agent will choose. Open each linked Skill to read its full description.</p>
      </details>
    </template>
  </section>
</template>

<style scoped>
.trigger-overlap { margin: 24px 0; padding: 16px; border: 1px solid var(--sb-line); overflow-wrap: anywhere; }
.trigger-overlap h3 { margin-top: 0; }
.scope { color: var(--sb-muted); }
.pairs { padding-left: 22px; }
.pairs li { margin: 8px 0; }
.pairs a { color: var(--sb-signal); }
</style>
