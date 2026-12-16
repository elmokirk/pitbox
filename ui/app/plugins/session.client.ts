import { captureSession } from '../utils/uiSession'

// After hydration: rewriting the address bar during it leaves the app hydrating.
export default defineNuxtPlugin(() => { onNuxtReady(() => captureSession(window.location, window.history, window.sessionStorage)) })
