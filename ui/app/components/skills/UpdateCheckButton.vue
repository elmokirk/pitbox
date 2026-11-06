<script setup lang="ts">
import { ref } from 'vue'
import type { RegistrySkill } from '#shared/types/pitbox'
import { useUpdateCheck } from '../../composables/useUpdateCheck'
import UpdateCheckDialog from './UpdateCheckDialog.vue'
defineProps<{ skills: RegistrySkill[] }>()
const open = ref(false)
const check = useUpdateCheck()
</script>
<template>
  <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Check for updates" @click="open = true">
    Check for updates
    <UBadge v-if="check.names.value.length" color="warning" class="ml-2">{{ check.names.value.length }} updates</UBadge>
  </UButton>
  <UpdateCheckDialog v-if="open" v-model:open="open" :skills="skills" />
</template>
