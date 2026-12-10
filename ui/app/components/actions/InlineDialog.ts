import { defineComponent, h } from 'vue'
export default defineComponent({ inheritAttrs: false, setup: (_, { slots, attrs }) => () => h('section', [attrs.title ? h('h2', { class: 'font-semibold mb-3' }, String(attrs.title)) : null, slots.body?.(), h('div', { class: 'sb-action-row' }, slots.footer?.())]) })
