<script setup lang="ts">
import { computed } from 'vue'
import { renderSkillMarkdown } from '../../utils/skillMarkdown'

const props = defineProps<{ source: string }>()
const rendered = computed(() => renderSkillMarkdown(props.source))
</script>

<template>
  <!-- Only renderer output reaches v-html; never the source prop. -->
  <section class="skill-markdown" aria-label="Skill instructions" v-html="rendered" />
</template>

<style scoped>
.skill-markdown { max-width: 75ch; min-width: 0; color: var(--sb-ink); font: 14px/1.75 var(--sb-font-body); overflow-wrap: anywhere; }
.skill-markdown :deep(h1), .skill-markdown :deep(h2), .skill-markdown :deep(h3), .skill-markdown :deep(h4), .skill-markdown :deep(h5), .skill-markdown :deep(h6) { margin: 1.5em 0 .6em; font-family: var(--sb-font-display); font-weight: 600; line-height: 1.4; }
.skill-markdown :deep(h1) { font-size: 1.6em; }
.skill-markdown :deep(h2) { font-size: 1.4em; }
.skill-markdown :deep(h3) { font-size: 1.2em; }
.skill-markdown :deep(> :first-child) { margin-top: 0; }
.skill-markdown :deep(p), .skill-markdown :deep(ul), .skill-markdown :deep(ol), .skill-markdown :deep(pre), .skill-markdown :deep(blockquote), .skill-markdown :deep(table) { margin-block: 1em; }
.skill-markdown :deep(ul) { list-style: disc; padding-left: 1.6em; }
.skill-markdown :deep(ol) { list-style: decimal; padding-left: 1.6em; }
.skill-markdown :deep(li + li) { margin-top: .3em; }
.skill-markdown :deep(a) { color: var(--sb-signal); text-decoration: underline; text-underline-offset: .2em; }
.skill-markdown :deep(a:focus-visible) { outline: 2px solid var(--sb-signal); outline-offset: 3px; }
.skill-markdown :deep(code) { font: .9em/1.7 var(--sb-font-data); background: var(--sb-hover); padding: .1em .3em; border-radius: var(--sb-radius); }
.skill-markdown :deep(pre) { max-width: 100%; overflow-x: auto; padding: 14px; border: 1px solid var(--sb-line); border-radius: var(--sb-radius); background: var(--sb-surface); white-space: pre-wrap; }
.skill-markdown :deep(pre code) { padding: 0; background: transparent; }
.skill-markdown :deep(blockquote) { border-left: 3px solid var(--sb-line); padding-left: 1em; color: var(--sb-muted); }
.skill-markdown :deep(table) { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; }
.skill-markdown :deep(th), .skill-markdown :deep(td) { border: 1px solid var(--sb-line); padding: .5em .75em; text-align: left; }
.skill-markdown :deep(hr) { border: 0; border-top: 1px solid var(--sb-line); margin-block: 1.5em; }
.skill-markdown :deep(.skill-markdown-image) { color: var(--sb-muted); }
</style>
