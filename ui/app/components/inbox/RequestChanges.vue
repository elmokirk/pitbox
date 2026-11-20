<script setup lang="ts">
import StatusBadge from '../StatusBadge.vue'
import type { CopyDiff, SkillScan } from '#shared/types/pitbox'
import DiffViewer from '../diff/DiffViewer.vue'
import SkillScanBlock from '../skills/SkillScanBlock.vue'
defineProps<{ name: string; diff?: CopyDiff; scan?: SkillScan }>()
</script>
<template><section><DiffViewer v-if="diff" :diff="diff" new-label="Proposed files" /><SkillScanBlock :name="name" :scan="scan" /><p v-if="!scan" role="status"><StatusBadge color="warning">Scan unavailable</StatusBadge> Review the scan in the approval plan before confirming.</p></section></template>
