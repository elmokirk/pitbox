import { watch } from 'vue'
import { useFeedback } from '../composables/useFeedback'

/** Lazy reads expose errors through Nuxt's payload, including failed server reads on hydration. */
export default defineNuxtPlugin(nuxtApp => {
  const feedback = useFeedback()
  watch(() => Object.entries(nuxtApp.payload._errors), entries => {
    for (const [key, error] of entries) if (error) feedback.failure(`Load ${key.replace(/[^a-zA-Z -]/g, ' ').trim() || 'data'}`, error)
  }, { deep: true, immediate: true })
})
