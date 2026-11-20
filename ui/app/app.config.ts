export default defineAppConfig({
  ui: {
    icons: { chevronDown: 'i-lucide-chevrons-up-down' },
    colors: { primary: 'purple', neutral: 'zinc', success: 'emerald', warning: 'amber', error: 'red' },
    button: {
      slots: { base: 'font-medium cursor-pointer data-[state=open]:ring-2 data-[state=open]:ring-primary/40' },
      compoundVariants: [{ color: 'primary', variant: 'solid', class: 'hover:bg-primary/90 active:bg-primary/90 focus-visible:outline-primary' }],
      defaultVariants: { size: 'md' }
    },
    input: { defaultVariants: { size: 'md' } },
    select: { slots: { content: 'w-auto min-w-(--reka-select-trigger-width) max-w-[min(32rem,90vw)]', base: 'data-[state=open]:ring-2 data-[state=open]:ring-primary/40', trailingIcon: 'text-primary/70 size-4' }, defaultVariants: { size: 'md' } },
    selectMenu: { slots: { content: 'w-auto min-w-(--reka-select-trigger-width) max-w-[min(32rem,90vw)]', base: 'data-[state=open]:ring-2 data-[state=open]:ring-primary/40', trailingIcon: 'text-primary/70 size-4' }, defaultVariants: { size: 'md' } },
    badge: { slots: { base: 'pitbox-status-badge' }, defaultVariants: { variant: 'subtle', size: 'sm' } },
    modal: { slots: { content: 'sm:max-w-2xl', title: 'text-base font-semibold', body: 'space-y-4', footer: 'sb-action-row' } },
    dropdownMenu: { slots: { content: 'min-w-48', item: 'cursor-pointer text-sm' } }
  }
})
