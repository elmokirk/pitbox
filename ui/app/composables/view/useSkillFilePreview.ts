import { computed, shallowRef, watch, type Ref } from 'vue'

export type SkillFilePreview = {
  name: string
  path: string
  kind: 'markdown' | 'text' | 'image' | 'unsupported'
  size: number
  content?: string
  mime?: string
  imageBase64?: string
  reason?: string
}

export const REQUEST_TIMEOUT_MS = 16000
export const IMAGE_LIMIT = 1024 * 1024
export const TEXT_LIMIT = 256 * 1024
export const LISTING_LIMIT_TEXT = '512 files and depth 8'
const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/** Why a selected entry needs no request (SKILL.md, blocked or oversized), or ''. */
export function localPreviewReason(path: string, entry?: { kind: string; size?: number; reason?: string }) {
  if (path === 'SKILL.md') return ''
  if (entry?.kind === 'blocked') return entry.reason || 'This entry is blocked and cannot be read.'
  const isImage = /\.(png|jpe?g|webp|gif)$/i.test(path)
  if ((entry?.size || 0) <= (isImage ? IMAGE_LIMIT : TEXT_LIMIT)) return ''
  return `File exceeds the ${isImage ? '1 MiB image' : '256 KiB text'} preview limit.`
}

/** A data URL for a well-formed, bounded image response, else ''. */
export function validImageSrc(file?: SkillFilePreview) {
  const data = file?.imageBase64
  if (file?.kind !== 'image' || !IMAGE_MIMES.includes(file.mime || '')
    || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > IMAGE_LIMIT
    || !data || data.length > Math.ceil(IMAGE_LIMIT / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return ''
  return `data:${file.mime};base64,${data}`
}

/**
 * Loads one bundle file at a time. Every change of skill, file or retry aborts the request in flight
 * (the watcher cleanup), so only the newest request can update the state.
 */
export function useSkillFilePreview(name: Ref<string>, selected: Ref<string>, localReason: Ref<string>) {
  const preview = shallowRef<SkillFilePreview>()
  const busy = shallowRef(false)
  const message = shallowRef('')
  const imageError = shallowRef(false)
  const retryCount = shallowRef(0)
  const imageSrc = computed(() => validImageSrc(preview.value))

  watch([name, selected, retryCount, localReason], async ([skillName, path], _previous, onCleanup) => {
    preview.value = undefined
    busy.value = false
    message.value = ''
    imageError.value = false
    if (path === 'SKILL.md' || localReason.value || !import.meta.client) return

    const controller = new AbortController()
    let timedOut = false
    let stale = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, REQUEST_TIMEOUT_MS)
    onCleanup(() => { stale = true; controller.abort(); clearTimeout(timer) })
    busy.value = true
    try {
      const response = await $fetch<SkillFilePreview>('/api/skill-file', {
        query: { name: skillName, file: path }, signal: controller.signal, timeout: REQUEST_TIMEOUT_MS, retry: 0
      })
      if (stale) return
      if (response.name !== skillName || response.path !== path) throw new Error('File response did not match the selection.')
      preview.value = response
    } catch (error: unknown) {
      if (stale) return
      const failure = error as { data?: { statusMessage?: string }; message?: string }
      message.value = timedOut ? 'File read timed out after 16 seconds.' : failure.data?.statusMessage || failure.message || 'Unable to read this file.'
    } finally {
      clearTimeout(timer)
      if (!stale) busy.value = false
    }
  }, { immediate: true, flush: 'sync' })

  return { preview, busy, message, imageError, imageSrc, retry: () => { retryCount.value++ } }
}
