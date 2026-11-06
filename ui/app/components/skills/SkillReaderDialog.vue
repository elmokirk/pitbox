<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import SkillReaderContent from './SkillReaderContent.vue'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ name: string }>()
const busy = ref(false)
const reader = ref<InstanceType<typeof SkillReaderContent> | null>(null)
function confirmClose() { return reader.value?.confirmClose() ?? true }
const guardedOpen = computed({ get: () => open.value, set: value => { if (value || (!busy.value && confirmClose())) open.value = value } })
let opener: HTMLElement | null = null
watch(open, value => {
  if (value && import.meta.client) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
}, { flush: 'sync' })
function restoreFocus(event: Event) {
  event.preventDefault()
  // A row menu item has unmounted by now; its retained name link is the fallback.
  const href = `/skills/${encodeURIComponent(props.name)}`
  const link = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find(anchor => anchor.getAttribute('href') === href)
  const target = opener?.isConnected && opener !== document.body ? opener : link
  target?.focus({ preventScroll: true })
}
</script>

<template>
  <UModal v-model:open="guardedOpen" :title="name" description="Read and edit the Skill bundle. Saving requires a reviewed diff and security scan."
    :dismissible="!busy" :close="busy ? { disabled: true } : true" :content="{ onCloseAutoFocus: restoreFocus }"
    :ui="{ content: 'sm:max-w-6xl h-[calc(100dvh-2rem)] max-h-[calc(100dvh-2rem)]', body: 'min-h-0 flex-1 overflow-hidden flex flex-col' }">
    <template #body><SkillReaderContent v-if="open" :key="name" ref="reader" :name="name" @busy="busy = $event" /></template>
  </UModal>
</template>
