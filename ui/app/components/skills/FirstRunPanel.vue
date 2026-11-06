<script setup lang="ts">
import { computed, ref, watch, onMounted, nextTick, useTemplateRef } from 'vue'
import type { AuditResponse, RegistryResponse } from '#shared/types/pitbox'
import { onboardingCount } from '../../utils/manageAgents'
const props = defineProps<{ skills?: RegistryResponse['skills']; audit?: AuditResponse['skills']; workspace?: string }>()
const emit = defineEmits<{ adopt: [] }>()
const dismissed = ref(true)
const later = useTemplateRef<HTMLButtonElement>('later')
const key = computed(() => `pitbox:onboarding:later:${props.workspace || 'workspace'}`)
function restoreDismissal() { try { dismissed.value = localStorage.getItem(key.value) === '1' } catch { dismissed.value = false } }
onMounted(restoreDismissal)
watch(key, restoreDismissal)
const count = computed(() => onboardingCount(props.skills, props.audit, dismissed.value))
watch(count, async value => { if (value) { await nextTick(); later.value?.focus() } }, { immediate: true })
function dismiss() {
  dismissed.value = true
  try { localStorage.setItem(key.value, '1') } catch { /* dismissal still lasts for this visit */ }
}
</script>
<template>
  <section v-if="count" class="sb-notice mb-4" aria-label="First run">
    <p>Pitbox found {{ count }} Skills installed in your agents.</p>
    <div class="flex gap-3 mt-3"><UButton label="Bring them in as staged Skills" @click="emit('adopt')" /><button ref="later" type="button" class="underline focus-visible:outline-2" @click="dismiss">Later</button></div>
    <p class="text-sm mt-2">Installed files stay untouched. You can also bring them in later from Installations.</p>
  </section>
</template>
