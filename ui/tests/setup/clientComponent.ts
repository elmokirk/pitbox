import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { transpile } from 'typescript'

// Vitest loads Vue files for SSR. Compile their actual template for the small
// client renderer tests too, so events, refs and lifecycle hooks remain real.
export function clientComponent(component: any, file: URL) {
  const { descriptor } = parse(readFileSync(file, 'utf8'))
  const bindings = compileScript(descriptor, { id: 'client-test' }).bindings
  const { code } = compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true, bindingMetadata: bindings })
  return { ...component, render: new Function('Vue', transpile(code))(Vue) }
}
