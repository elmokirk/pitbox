<script setup lang="ts">
import type { RawItem, RegistrySkill } from '#shared/types/pitbox'
import { useFeedback } from '../../composables/useFeedback'
import { parseSourceInput } from '../../utils/sourceInput'
import { CANDIDATE_PAGE_SIZE, pageCount } from '../../utils/view/paging'
import { canActivate } from '../../utils/view/skillPath'
import PagerNav from '../PagerNav.vue'
import ImportOptions from './ImportOptions.vue'
import { importSelection } from '../../utils/importSelection'
import { MAX_UPLOAD } from '#shared/constants'
const props = defineProps<{ raw: RawItem[]; candidates: RegistrySkill[]; busy: boolean }>()
const emit = defineEmits<{ ingest: [source: { source: string; skill?: string; rename?: string }]; activate: [name: string]; staged: [] }>()
const feedback = useFeedback()
const url = ref('')
const selectedSkill = ref('')
const targetName = ref('')
const parsed = computed(() => { try { return parseSourceInput(url.value) } catch { return null } })
const parsedLabel = computed(() => parsed.value ? `Will import ${parsed.value.skill || 'Skills'} from ${new URL(parsed.value.source).host}${new URL(parsed.value.source).pathname}` : '')
function importSource() {
  try { emit('ingest', importSelection(parseSourceInput(url.value).source, selectedSkill.value, targetName.value)) }
  catch (cause) { message.value = feedback.failure('Review import', cause) }
}
watch(parsed, value => { selectedSkill.value = value?.skill || '' })
const file = shallowRef<File | null>(null)
const fileError = ref('')
function selectFile(value: File | null | undefined) {
  file.value = null
  fileError.value = value && !/\.(zip|skill)$/i.test(value.name) ? 'Choose one ZIP or .skill file.'
    : value && value.size > MAX_UPLOAD ? 'File exceeds the 10 MiB upload limit.' : ''
  if (!fileError.value) file.value = value || null
}
function rejectFile() { file.value = null; fileError.value = 'Choose one ZIP or .skill file.' }
const uploading = ref(false)
const message = ref('')
const query = ref('')
const page = ref(1)
const tab = ref('source')
const filtered = computed(() => props.candidates.filter(skill => skill.name.toLowerCase().includes(query.value.toLowerCase())))
const visibleCandidates = computed(() => filtered.value.slice((page.value - 1) * CANDIDATE_PAGE_SIZE, page.value * CANDIDATE_PAGE_SIZE))
const pages = computed(() => pageCount(filtered.value.length, CANDIDATE_PAGE_SIZE))
const tabs = [{ label: 'Add a source', slot: 'source', value: 'source' }, { label: 'Uploaded files', slot: 'files', value: 'files' }, { label: 'Review candidates', slot: 'candidates', value: 'candidates' }]
async function upload() {
  if (!file.value || uploading.value || props.busy) return
  try {
    const selection = importSelection('', selectedSkill.value, targetName.value)
    selectFile(file.value)
    if (!file.value) return
    uploading.value = true; message.value = ''
    const form = new FormData()
    form.append('file', file.value, file.value.name)
    const result = await $fetch<{ staged: string[] }>('/api/ingest/upload', { method: 'POST', body: form })
    if (result.staged.length !== 1 || !result.staged[0]) throw new Error('Upload returned no file. Try again.')
    message.value = `Uploaded ${result.staged.join(', ')}. Preparing import review.`
    file.value = null
    emit('staged')
    emit('ingest', { ...selection, source: `ingest/raw/${result.staged[0]}` })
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
          <form class="source-url-form grid gap-4" @submit.prevent="importSource"><UFormField label="Source link or skills.sh command"><UInput v-model="url" type="text" class="w-full" placeholder="https://github.com/org/repo" required /></UFormField><ImportOptions v-model:skill="selectedSkill" v-model:rename="targetName" :disabled="busy" /><div class="sb-action-row"><UButton type="submit" label="Review import" :disabled="busy || !url.trim()" /></div></form>
          <p v-if="parsedLabel" role="status" class="text-sm text-muted">{{ parsedLabel }}</p>
          <div class="upload"><UFormField label="Or upload a file" description="Upload stores a file; it does not install it."><UFileUpload :model-value="file" accept=".zip,.skill" :multiple="false" :dropzone="true" :disabled="busy || uploading" :file-image="false" layout="list" position="inside" label="Drop a ZIP or .skill file here, or choose a file" description="One ZIP or .skill file, up to 10 MiB." class="w-full min-h-36" @update:model-value="selectFile" @reject="rejectFile"><template #file-name="{ file: selectedFile }"><UTooltip :text="selectedFile.name"><span tabindex="0" class="block truncate">{{ selectedFile.name }}</span></UTooltip></template></UFileUpload></UFormField><p v-if="fileError" role="alert" class="text-sm text-error">{{ fileError }}</p><UButton color="primary" icon="i-lucide-upload" label="Upload and review" :loading="uploading" :disabled="!file || busy || uploading" @click="upload" /></div>
          <p v-if="message" role="status" class="sb-notice">{{ message }}</p>
        </div>
      </template>
      <template #files><ul class="source-list"><li v-for="item in raw" :key="item.name"><UIcon name="i-lucide-file-archive" class="size-4 text-muted" /><div class="grow min-w-0"><p class="break-words">{{ item.name }}</p><template v-if="item.importedAs?.length"><small class="text-muted">Imported. Already in your workspace as </small><NuxtLink v-for="name in item.importedAs" :key="name" :to="`/skills/${encodeURIComponent(name)}`" class="import-link">{{ name }}</NuxtLink></template><small v-else class="text-muted">{{ item.isDir ? 'Folder · use the CLI to import' : `${Math.ceil(item.size / 1024)} KB · not imported yet` }}</small></div><UButton v-if="!item.isDir && !item.importedAs?.length" color="neutral" variant="outline" size="sm" :disabled="busy" label="Review import" @click="emit('ingest', { source: `ingest/raw/${item.name}` })" /></li></ul><div v-if="!raw.length" class="empty"><p>No uploaded files. Open Add a source to upload a ZIP or .skill file.</p><UButton label="Add a source" variant="link" @click="tab = 'source'" /></div></template>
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
.source-list li { display: flex; align-items: center; gap: 12px; padding: 12px 4px; border-bottom: 1px solid var(--sb-line); font-size: 14px; }
</style>
