import { announceSession } from '../utils/uiConfirmation'

// The launcher that started this server receives the session secret over its IPC channel (no IPC, no secret handed out).
export default defineNitroPlugin(() => { announceSession() })
