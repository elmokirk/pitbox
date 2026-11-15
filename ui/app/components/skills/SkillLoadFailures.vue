<script setup lang="ts">
import type { SkillLoadFailures } from '#shared/types/pitbox'

defineProps<{ failures?: SkillLoadFailures }>()
</script>
<template>
  <aside v-if="failures?.total" role="alert" class="sb-notice my-4">
    <UBadge color="warning" variant="subtle">{{ failures.total }} {{ failures.total === 1 ? 'Skill' : 'Skills' }} could not be loaded</UBadge>
    <ul class="my-3 space-y-1">
      <li v-for="item in failures.items" :key="item.path">
        <strong>{{ item.name }}</strong>
        <UTooltip :text="item.path"><UButton icon="i-lucide-info" color="neutral" variant="ghost" size="xs" :aria-label="`Folder for ${item.name}`" /></UTooltip>
        : {{ item.message }}
      </li>
    </ul>
    <p v-if="failures.truncated" class="mb-3">Showing the first 50 affected Skills.</p>
    <p>Fix the file, then run Refresh. For full details, run <code>pitbox validate</code> in a terminal.</p>
  </aside>
</template>
