// Inspect module identities before minification can erase package names.
export function runtimeDependencyGuard() {
  const forbidden = /(?:^|\/)node_modules\/(node-forge|listhen|braces|micromatch|esbuild|deepmerge)(?:\/|$)/
  return {
    name: 'pitbox-runtime-dependency-guard',
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        for (const id of Object.keys(chunk.modules)) {
          const match = id.replaceAll('\\', '/').match(forbidden)
          if (match) throw new Error(`Build-only dependency in shipped UI: ${match[1]}`)
        }
      }
    }
  }
}
