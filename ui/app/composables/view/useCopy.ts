/** Clipboard copy with a "which button was copied" marker and a visible failure message. */
export function useCopy(unavailableMessage: string) {
  const copied = ref<string | false>(false)
  const copyError = ref('')

  function reset() {
    copied.value = false
    copyError.value = ''
  }

  /** Resolves true when the text reached the clipboard. */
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
