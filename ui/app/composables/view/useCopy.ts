export function useCopy(unavailableMessage: string) {
  const copied = ref<string | false>(false)
  const copyError = ref('')

  function reset() {
    copied.value = false
    copyError.value = ''
  }

  async function copy(text: string, key = 'copied') {
    reset()
    try {
      await navigator.clipboard.writeText(text)
      copied.value = key
      return true
    } catch {
      copyError.value = unavailableMessage
      return false
    }
  }

  return { copied, copyError, copy, reset }
}
