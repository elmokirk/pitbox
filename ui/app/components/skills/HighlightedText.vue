<script setup lang="ts">
const props = defineProps<{ text: string; phrase: string }>()
const parts = computed(() => {
  const index = props.phrase ? props.text.toLowerCase().indexOf(props.phrase.toLowerCase()) : -1
  if (index < 0) return { before: props.text, match: '', after: '' }
  const end = index + props.phrase.length
  return { before: props.text.slice(0, index), match: props.text.slice(index, end), after: props.text.slice(end) }
})
</script>
<template>
  <p>{{ parts.before }}<mark v-if="parts.match">{{ parts.match }}</mark>{{ parts.after }}</p>
</template>
<style scoped>
mark { background: var(--sb-active); color: var(--sb-ink); }
</style>
