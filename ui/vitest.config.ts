import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: { '#shared': fileURLToPath(new URL('./shared', import.meta.url)) } }, // Nuxt's alias, for code imported outside Nuxt
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.mjs'], setupFiles: ['tests/setup/workspace.ts'] }
})
