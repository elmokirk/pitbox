import { defineComponent, h } from 'vue'
// Render the same review inside its owning dialog without another focus trap or overlay.
export default defineComponent({ inheritAttrs: false, setup: (_, { slots, attrs }) => () => h('section', [h('h2', { class: 'font-semibold mb-3' }, String(attrs.title || '')), slots.body?.(), h('div', { class: 'sb-action-row' }, slots.footer?.())]) })
