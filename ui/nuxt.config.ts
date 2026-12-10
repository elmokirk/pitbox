import { runtimeDependencyGuard } from './scripts/runtime-dependency-guard.mjs'
// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  sourcemap: { server: false, client: false },
  nitro: { sourceMap: false, minify: true, noExternals: true, rollupConfig: { plugins: [runtimeDependencyGuard()] }, routeRules: {
    '/**': { headers: {
      'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    } }
  } },
  vite: { build: { rollupOptions: { plugins: [runtimeDependencyGuard()] } } },
  buildId: 'pitbox-ui',
  experimental: { appManifest: false, externalVue: false },
  modules: ['@nuxt/ui'],
  ui: { fonts: false },
  colorMode: { preference: 'dark', fallback: 'dark' },
  // Bundle only icons used by the app, including dynamic choices in TS and Nuxt UI.
  // No icon API route or external fallback is needed in this local-only product.
  icon: { serverBundle: false, provider: 'none', fallbackToApi: false, collections: ['lucide', 'simple-icons'], customCollections: [{ prefix: 'pitbox', dir: './app/assets/icons' }], clientBundle: { scan: { globInclude: ['app/**/*.{vue,ts}'] } } },
  devServer: {
    port: Number(process.env.PITBOX_PORT) || 3690,
    host: '127.0.0.1'
  },
  css: ['~/assets/css/main.css', '~/assets/css/sidebar.css']
})
