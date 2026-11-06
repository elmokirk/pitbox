// Reuse the installed CLI's workspace resolution, local listener and process cleanup.
import { uiCommand } from '../../scripts/commands/ui.mjs'
await uiCommand(undefined, [], { port: process.env.PITBOX_PORT, noOpen: true })
