<script setup lang="ts">
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import LoadingSkeleton from '../LoadingSkeleton.vue'
import { computed, ref, shallowRef, watch } from 'vue'
import SkillMarkdown from './SkillMarkdown.vue'
import SkillTextEditor from './SkillTextEditor.vue'
import { confirmDiscard } from '../../utils/skillEdit'
import { LISTING_LIMIT_TEXT, REQUEST_TIMEOUT_MS, localPreviewReason, useSkillFilePreview } from '../../composables/view/useSkillFilePreview'
import { buildSkillFileTree, resolveSkillMarkdownLink, type SkillBundleFile } from '../../utils/skillFileTree'

const props = defineProps<{ name: string; skillMd: string }>()
const emit = defineEmits<{ dirty: [value: boolean]; saved: []; busy: [value: boolean] }>()
const editing = ref(false)
const editDirty = ref(false)
const editContent = ref('')
const editError = ref('')
const editable = computed(() => !busy.value && !message.value && !localReason.value && (selected.value === 'SKILL.md' || ['markdown', 'text'].includes(preview.value?.kind || '')) && (selected.value !== 'SKILL.md' || new TextEncoder().encode(props.skillMd).length <= 256 * 1024))
async function startEdit() {
  const filePath = selected.value, skillName = props.name
  editError.value = ''
  try {
    // Fetch SKILL.md through the same bounded binary/link checks as every other file.
    const file = await $fetch<{ kind: string; content?: string }>('/api/skill-file', { query: { name: skillName, file: filePath } })
    if (filePath !== selected.value || skillName !== props.name) return
    if (!['markdown', 'text'].includes(file.kind) || typeof file.content !== 'string') throw new Error('Only bounded text files can be edited.')
    editContent.value = file.content
    editing.value = true
  } catch (cause) { editError.value = cause instanceof Error ? cause.message : 'Unable to edit file' }
}
function setDirty(value: boolean) { editDirty.value = value; emit('dirty', value) }
type Listing = { name: string; files: SkillBundleFile[]; truncated: boolean; warnings: { type: string; message: string }[] }
const name = computed(() => props.name)
const { data: listing, pending: listingPending, error: listingError, refresh } = useLazyFetch<Listing>('/api/skill-files', {
  key: computed(() => `skill-files:${name.value}`), query: { name }, timeout: REQUEST_TIMEOUT_MS, retry: 0
})
const selected = shallowRef('SKILL.md')
const collapsed = ref(new Set<string>())
const linkMessage = shallowRef('')
const files = computed(() => listing.value?.name === name.value ? listing.value.files : [])
// SKILL.md is already read by skill-detail, including when enumeration fails.
const tree = computed(() => buildSkillFileTree(files.value.some(file => file.path === 'SKILL.md')
  ? files.value : [{ path: 'SKILL.md', kind: 'file', size: 0 }, ...files.value]))
const visibleRows = computed(() => tree.value.filter(row => !row.ancestors.some(parent => collapsed.value.has(parent))))
const entry = computed(() => tree.value.find(row => row.path === selected.value && row.kind !== 'folder'))
const localReason = computed(() => localPreviewReason(selected.value, entry.value))
const { preview, busy, message, imageError, imageSrc, retry } = useSkillFilePreview(name, selected, localReason)
const markdownSource = computed(() => selected.value === 'SKILL.md'
  ? props.skillMd.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
  : preview.value?.content || '')

function toggleFolder(path: string) {
  if (collapsed.value.has(path)) collapsed.value.delete(path)
  else collapsed.value.add(path)
}
function select(path: string) {
  if (path === selected.value) return
  if (!confirmDiscard(editDirty.value)) return
  editing.value = false
  setDirty(false)
  linkMessage.value = ''
  for (const parent of tree.value.find(row => row.path === path)?.ancestors || []) collapsed.value.delete(parent)
  selected.value = path
}
function followLink(event: MouseEvent) {
  const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
  const href = anchor?.getAttribute('href')
  if (!href || /^(https?:|mailto:)/i.test(href) || href.startsWith('#')) return
  event.preventDefault()
  const path = resolveSkillMarkdownLink(selected.value, href)
  if (path && tree.value.some(row => row.path === path && row.kind !== 'folder')) select(path)
  else linkMessage.value = 'This link is outside the Skill folder or is not in the available file listing.'
}

watch(name, () => { selected.value = 'SKILL.md'; collapsed.value.clear(); linkMessage.value = '' }, { flush: 'sync' })
</script>

<template>
  <div class="bundle-viewer">
    <nav class="bundle-files" aria-label="Skill files" tabindex="0">
      <h3 class="panel-title">Skill folder</h3>
      <LoadingSkeleton v-if="listingPending" label="Loading file listing" :rows="5" />
      <div v-if="listingError" role="alert" class="file-notice"><p>Unable to list Skill files. {{ listingError.message }}</p><UButton color="neutral" variant="outline" size="xs" label="Retry listing" @click="refresh()" /></div>
      <div v-if="listing?.name === name && listing.truncated" class="file-notice" role="status"><p>Partial listing. Enumeration is limited to {{ LISTING_LIMIT_TEXT }}.</p><UButton color="neutral" variant="outline" size="xs" label="Retry listing" @click="refresh()" /></div>
      <p v-for="(warning, index) in listing?.name === name ? listing.warnings : []" :key="index" class="file-notice">{{ warning.message }}</p>
      <ul class="file-list">
        <li v-for="row in visibleRows" :key="row.path">
          <button type="button" class="file-button" :style="{ paddingLeft: `${8 + row.depth * 14}px` }" :title="row.path"
            :aria-expanded="row.kind === 'folder' ? !collapsed.has(row.path) : undefined"
            :aria-current="row.kind !== 'folder' && selected === row.path ? 'true' : undefined"
            @click="row.kind === 'folder' ? toggleFolder(row.path) : select(row.path)">
            <span v-for="level in row.depth" :key="level" class="tree-guide" aria-hidden="true" :class="{ 'tree-guide-branch': level === row.depth }" :style="{ left: `${8 + (level - 1) * 14}px` }" />
            <UIcon :name="row.kind === 'folder' ? (collapsed.has(row.path) ? 'i-lucide-folder' : 'i-lucide-folder-open') : row.kind === 'blocked' ? 'i-lucide-lock' : 'i-lucide-file-text'" class="size-4 shrink-0" />
            <span>{{ row.label }}</span><small v-if="row.kind === 'blocked'">Blocked</small>
          </button>
        </li>
      </ul>
    </nav>
    <section class="bundle-preview" tabindex="0" aria-label="File preview" :aria-busy="busy">
      <div class="preview-heading"><h3 class="panel-title">{{ selected }}</h3><WorkspaceActionTooltip v-if="editable && !editing" write v-slot="{ busy: operationBusy }"><UButton :disabled="operationBusy" label="Edit file" icon="i-lucide-pencil" color="neutral" variant="outline" size="sm" @click="startEdit" /></WorkspaceActionTooltip><span>{{ selected === 'SKILL.md' ? 'Markdown' : entry?.kind === 'blocked' ? 'Blocked' : preview?.kind || 'Preview' }}</span></div>
      <p v-if="editError" role="alert">{{ editError }}</p>
      <p v-if="linkMessage" role="status" class="file-notice">{{ linkMessage }}</p>
      <SkillTextEditor v-if="editing" :name="name" :file="selected" :content="editContent" @dirty="setDirty" @busy="emit('busy', $event)" @close="editing = false" @saved="retry(); emit('saved')" />
      <div v-else-if="localReason" role="status" class="file-notice"><p>{{ entry?.kind === 'blocked' ? 'Blocked' : 'Unsupported' }}: {{ localReason }}</p></div>
      <LoadingSkeleton v-else-if="busy" label="Loading file" :rows="8" />
      <div v-else-if="message" role="alert" class="file-notice"><p>{{ message }}</p><UButton color="neutral" variant="outline" label="Retry file" @click="retry()" /></div>
      <div v-else-if="selected === 'SKILL.md' || preview?.kind === 'markdown'" @click="followLink"><SkillMarkdown :source="markdownSource" /></div>
      <pre v-else-if="preview?.kind === 'text'" class="sb-code file-source">{{ preview.content }}</pre>
      <template v-else-if="preview?.kind === 'image'">
        <img v-if="imageSrc && !imageError" :src="imageSrc" :alt="selected" class="file-image" @error="imageError = true">
        <div v-else role="status" class="file-notice"><p>Unsupported image or unavailable preview.</p><UButton color="neutral" variant="outline" size="xs" label="Retry file" @click="retry()" /></div>
      </template>
      <div v-else-if="preview" role="status" class="file-notice"><p>Unsupported: {{ preview.reason || 'This file cannot be previewed.' }}</p><UButton color="neutral" variant="outline" size="xs" label="Retry file" @click="retry()" /></div>
      <p class="preview-limits">Text up to 256 KiB can be edited after review. Binary and oversized files stay read-only. PNG/JPEG/WebP/GIF preview up to 1 MiB. HTML and SVG are source text.</p>
    </section>
  </div>
</template>

<style scoped>
.bundle-viewer { display: grid; grid-template-columns: 200px minmax(0, 1fr); min-height: 0; height: 55vh; border-top: 1px solid var(--sb-line); border-bottom: 1px solid var(--sb-line); }
.bundle-files, .bundle-preview { min-width: 0; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 16px 12px; }
.bundle-files { border-right: 1px solid var(--sb-line); }
.bundle-preview { padding: 20px; }
.panel-title { font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }
.preview-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
.preview-heading span, .file-notice, .preview-limits { color: var(--sb-muted); font-size: 12px; overflow-wrap: anywhere; }
.file-notice { margin-block: 12px; }
.file-list { margin-top: 12px; }
.tree-guide { position: absolute; top: 0; bottom: 0; width: 14px; border-left: 1px solid var(--sb-line); pointer-events: none; }
.tree-guide-branch::after { content: ""; position: absolute; top: 50%; width: 10px; border-top: 1px solid var(--sb-line); }
.file-button { position: relative; display: flex; align-items: center; gap: 6px; width: 100%; padding: 7px 8px; font-size: 12px; text-align: left; border-radius: var(--sb-radius); cursor: pointer; }
.file-button span { min-width: 0; overflow-wrap: anywhere; }
.file-button small { color: var(--sb-muted); font-size: 10px; }
.file-button:hover { background: var(--sb-hover); }
.file-button[aria-current="true"] { background: var(--sb-active); color: var(--sb-signal); }
.file-button:focus-visible { outline: 2px solid var(--sb-signal); outline-offset: -2px; }
.file-source { white-space: pre; max-width: 100%; overflow: auto; }
.file-image { display: block; max-width: 100%; max-height: 45vh; object-fit: contain; }
.preview-limits { margin-top: 24px; }
@media (max-width: 639px) { .bundle-viewer { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(80px, 30%) minmax(0, 1fr); } .bundle-files { border-right: 0; border-bottom: 1px solid var(--sb-line); } }
</style>
