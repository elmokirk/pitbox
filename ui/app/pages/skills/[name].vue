<script setup lang="ts">
import SkillReaderContent from '../../components/skills/SkillReaderContent.vue'
const route = useRoute()
const name = computed(() => String(route.params.name || ''))
</script>
<template>
  <div class="standalone-reader"><SkillReaderContent :key="name" :name="name" standalone :manage="route.query.manage === '1'" /></div>
</template>
<style scoped>
.standalone-reader { min-width: 0; }
</style>
