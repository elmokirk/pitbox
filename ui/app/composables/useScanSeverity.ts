import { onMounted, ref, watch } from 'vue'
import { readSeverityFilter, type SeverityFilter } from '../utils/scanFindings'
const key = 'pitbox.scan.severity'
export function useScanSeverity() {
  const severity = ref<SeverityFilter>('high')
  onMounted(() => {
    try { severity.value = readSeverityFilter(window.sessionStorage.getItem(key)) } catch { /* Storage is optional. */ }
  })
  watch(severity, value => {
    try { window.sessionStorage.setItem(key, value) } catch { /* Keep filtering usable without storage. */ }
  })
  return severity
}
