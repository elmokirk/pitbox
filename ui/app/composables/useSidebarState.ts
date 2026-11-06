import { onMounted, onUnmounted, ref } from 'vue'

const STORAGE_KEY = 'pitbox.sidebar.collapsed'
export function useSidebarState() {
  const collapsed = ref(false)
  let media: MediaQueryList | undefined
  let preferred: boolean | null = null
  const resize = () => { collapsed.value = preferred ?? !!media?.matches }
  onMounted(() => {
    try { const saved = window.localStorage.getItem(STORAGE_KEY); preferred = saved === 'true' ? true : saved === 'false' ? false : null } catch { /* Storage is optional. */ }
    media = window.matchMedia('(max-width: 1279px)')
    resize()
    media.addEventListener('change', resize)
  })
  onUnmounted(() => media?.removeEventListener('change', resize))
  function toggle() {
    collapsed.value = !collapsed.value
    preferred = collapsed.value
    try { window.localStorage.setItem(STORAGE_KEY, String(preferred)) } catch { /* Keep the toggle usable without storage. */ }
  }
  return { collapsed, toggle }
}
