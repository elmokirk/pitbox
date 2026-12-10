<script setup lang="ts">
import ActionMenu from './ActionMenu.vue'
import type { SkillActionContext, SkillActionSkill } from '../../utils/actionCatalog'
defineProps<{ names: string[]; missing: string[]; skills: SkillActionSkill[]; ctx: Omit<SkillActionContext, 'selected'>; workspaceBlocked?: boolean }>()
const emit = defineEmits<{ clear: [] }>()
</script>

<template>
  <section v-if="names.length" class="selection" aria-label="Selected skills">
    <div class="sb-toolbar">
      <strong class="text-sm">{{ names.length }} selected</strong>
      <UButton color="neutral" variant="ghost" size="sm" label="Clear" @click="emit('clear')" />
      <span class="grow" />
      <slot name="actions"><ActionMenu :selected="names" :skills="skills" :ctx="ctx" :workspace-blocked="workspaceBlocked" /></slot>
    </div>
    <p v-if="missing.length" role="alert" class="text-error text-sm mt-2">Missing from workspace: {{ missing.join(', ') }}. Clear this selection before continuing.</p>
  </section>
</template>

<style scoped>
.selection { position: sticky; bottom: 12px; z-index: 5; padding: 12px; margin-top: 16px; background: var(--sb-surface); border: 1px solid var(--sb-line); border-radius: 8px; box-shadow: 0 4px 16px rgb(0 0 0 / .06); }
</style>
