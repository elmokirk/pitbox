<script setup lang="ts">
import type { RawItem, RegistrySkill } from '#shared/types/pitbox'
import { useFeedback } from '../../composables/useFeedback'
import { parseSourceInput } from '../../utils/sourceInput'
import { CANDIDATE_PAGE_SIZE, pageCount } from '../../utils/view/paging'
import { canActivate } from '../../utils/view/skillPath'
import PagerNav from '../PagerNav.vue'
const props = defineProps<{ raw: RawItem[]; candidates: RegistrySkill[]; busy: boolean }>()
const emit = defineEmits<{ ingest: [source: { source: string; skill?: string }]; activate: [name: string]; staged: [] }>()
const feedback = useFeedback()
const url = ref('')
const parsed = computed(() => { try { return parseSourceInput(url.value) } catch { return null } })
const parsedLabel = computed(() => parsed.value ? `Will import ${parsed.value.skill || 'Skills'} from ${new URL(parsed.value.source).host}${new URL(parsed.value.source).pathname}` : '')
function importSource() {
  try { emit('ingest', parseSourceInput(url.value)) }
  catch (cause) { message.value = feedback.failure('Review import', cause) }
}
const file = shallowRef<File | null>(null)
const picker = ref<HTMLInputElement>()
const uploading = ref(false)
const message = ref('')
const query = ref('')
const page = ref(1)
const tab = ref('source')
const filtered = computed(() => props.candidates.filter(skill => skill.name.toLowerCase().includes(query.value.toLowerCase())))
const visibleCandidates = computed(() => filtered.value.slice((page.value - 1) * CANDIDATE_PAGE_SIZE, page.value * CANDIDATE_PAGE_SIZE))
const pages = computed(() => pageCount(filtered.value.length, CANDIDATE_PAGE_SIZE))
const tabs = [{ label: 'Add a source', slot: 'source', value: 'source' }, { label: 'Staged files', slot: 'files', value: 'files' }, { label: 'Review candidates', slot: 'candidates', value: 'candidates' }]
async function upload() {
  if (!file.value || uploading.value || props.busy) return
  uploading.value = true; message.value = ''
  try {
    const form = new FormData()
    form.append('file', file.value, file.value.name)
    const result = await $fetch<{ staged: string[] }>('/api/ingest/upload', { method: 'POST', body: form })
    if (result.staged.length !== 1 || !result.staged[0]) throw new Error('Upload returned no file. Try again.')
    message.value = `Uploaded ${result.staged.join(', ')}. Preparing import review.`
    file.value = null
    if (picker.value) picker.value.value = ''
    emit('staged')
    emit('ingest', { source: `ingest/raw/${result.staged[0]}` })
  }
  catch (cause) { message.value = feedback.failure('Upload file', cause) }
  finally { uploading.value = false }
}
watch(query, () => { page.value = 1 })
</script>
<template>
  <section>
    <UTabs v-model="tab" :items="tabs" variant="link" :ui="{ content: 'pt-6', list: 'flex-wrap h-auto', trigger: 'flex-none whitespace-normal grow justify-center' }">
      <template #source>
        <div class="intake-form"><h2>Add a Skill source</h2><p class="text-sm text-muted">Import a GitHub or skills.sh link, or upload a ZIP / .skill file. You review the candidate before activation.</p>
          <form class="source-url-form flex flex-wrap gap-2 items-end" @submit.prevent="importSource"><UFormField label="Source link or skills.sh command" class="w-full sm:w-auto grow"><UInput v-model="url" type="text" class="w-full" placeholder="https://github.com/org/repo" required /></UFormField><UButton type="submit" label="Review import" :disabled="busy || !url.trim()" /></form>
          <p v-if="parsedLabel" role="status" class="text-sm text-muted">{{ parsedLabel }}</p>
          <div class="upload"><UFormField label="Or upload a file" description="ZIP or .skill, up to 10 MiB. Upload stores a file; it does not install it."><input ref="picker" class="file-picker" type="file" accept=".zip,.skill" @change="file = ($event.target as HTMLInputElement).files?.[0] || null" /></UFormField><p v-if="file" role="status" class="text-sm break-all">Selected: {{ file.name }}</p><UButton color="primary" icon="i-lucide-upload" label="Upload and review" :loading="uploading" :disabled="!file || busy || uploading" @click="upload" /></div>
          <p v-if="message" role="status" class="sb-notice">{{ message }}</p>
        </div>
      </template>
      <template #files><ul class="source-list"><li v-for="item in raw" :key="item.name"><UIcon name="i-lucide-file-archive" class="size-4 text-muted" /><div class="grow min-w-0"><p class="break-words">{{ item.name }}</p><template v-if="item.importedAs?.length"><small class="text-muted">Imported. Already in your workspace as </small><NuxtLink v-for="name in item.importedAs" :key="name" :to="`/skills/${encodeURIComponent(name)}`" class="import-link">{{ name }}</NuxtLink></template><small v-else class="text-muted">{{ item.isDir ? 'Folder · use the CLI to import' : `${Math.ceil(item.size / 1024)} KB · not imported yet` }}</small></div><UButton v-if="!item.isDir && !item.importedAs?.length" color="neutral" variant="outline" size="sm" :disabled="busy" label="Review import" @click="emit('ingest', { source: `ingest/raw/${item.name}` })" /></li></ul><div v-if="!raw.length" class="empty"><p>No staged files. Open Add a source to upload a ZIP or .skill file.</p><UButton label="Add a source" variant="link" @click="tab = 'source'" /></div></template>
      <template #candidates>
        <p class="text-sm text-muted mb-4">Read a candidate, then review its activation. Installation is a separate choice.</p><UInput v-model="query" type="search" icon="i-lucide-search" aria-label="Search candidates" placeholder="Find a candidate…" class="w-full mb-4" />
        <ul class="source-list"><li v-for="candidate in visibleCandidates" :key="candidate.name"><UIcon name="i-lucide-file-text" class="size-4 text-muted" /><NuxtLink :to="`/skills/${encodeURIComponent(candidate.name)}`" class="grow min-w-0 break-words">{{ candidate.name }}</NuxtLink><UButton v-if="canActivate(candidate)" color="neutral" variant="outline" size="sm" :disabled="busy" label="Review activation" @click="emit('activate', candidate.name)" /><small v-else class="text-muted">Use its Library root</small></li></ul>
        <div v-if="!filtered.length" class="empty"><p>No candidates match. Clear your search or add a source to import your first candidate.</p><UButton v-if="query" label="Clear search" variant="link" @click="query = ''" /><UButton label="Add a source" variant="link" @click="tab = 'source'" /></div><PagerNav v-model="page" :pages="pages" label="Candidate pages" />
      </template>
    </UTabs>
  </section>
</template>
<style scoped>
.import-link { text-decoration: underline; margin-right: 8px; }
.intake-form { max-width: 680px; display: grid; gap: 20px; }
.upload { display: grid; gap: 12px; padding-top: 16px; border-top: 1px solid var(--sb-line); }
.upload > :last-child { justify-self: start; }
.file-picker { display: block; font-size: 13px; padding: 8px 0; width: 100%; }
.file-picker::file-selector-button { background: var(--sb-hover); border: 1px solid var(--sb-line); border-radius: var(--sb-radius); padding: 6px 10px; margin-right: 10px; cursor: pointer; }
.source-list li { display: flex; align-items: center; gap: 12px; padding: 12px 4px; border-bottom: 1px solid var(--sb-line); font-size: 14px; }
</style>
