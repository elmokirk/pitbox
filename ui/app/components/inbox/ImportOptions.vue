<script setup lang="ts">
import { computed } from 'vue'
import { isSkillName, SKILL_NAME_PATTERN } from '#shared/constants'
const props = defineProps<{ skill: string; rename: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:skill': [value: string]; 'update:rename': [value: string] }>()
const nameError = 'Use lowercase letters and digits separated by single hyphens, up to 128 characters.'
const skillError = computed(() => props.skill && !isSkillName(props.skill) ? nameError : '')
const renameError = computed(() => props.rename && !isSkillName(props.rename) ? nameError : '')
</script>
<template>
  <details :open="!!(skill || rename || skillError || renameError)">
    <summary>Advanced</summary>
    <div class="grid gap-4 mt-4">
    <UFormField label="Skill to import" :error="skillError || undefined">
      <template #label><span class="inline-flex items-center gap-1">Skill to import<UTooltip text="Optional original unit name. Leave blank to use the source selection."><UButton type="button" icon="i-lucide-info" color="neutral" variant="ghost" size="xs" aria-label="About Skill to import" /></UTooltip></span></template>
      <UInput :model-value="skill" aria-label="Skill to import" :pattern="SKILL_NAME_PATTERN" :maxlength="128" :disabled="disabled" class="w-full" @update:model-value="emit('update:skill', String($event))" />
    </UFormField>
    <UFormField label="Target name" :error="renameError || undefined">
      <template #label><span class="inline-flex items-center gap-1">Target name<UTooltip text="Optional full workspace name for one unit, for example team-your-skill. Only the root is renamed."><UButton type="button" icon="i-lucide-info" color="neutral" variant="ghost" size="xs" aria-label="About Target name" /></UTooltip></span></template>
      <UInput :model-value="rename" aria-label="Target name" :pattern="SKILL_NAME_PATTERN" :maxlength="128" :disabled="disabled" class="w-full" @update:model-value="emit('update:rename', String($event))" />
    </UFormField>
    </div>
  </details>
</template>
