<script setup lang="ts">
import AgentConnectDialog from '../components/agents/AgentConnectDialog.vue'
import HelpCenterDialog from '../components/HelpCenterDialog.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useSidebarState } from '../composables/useSidebarState'
import { provideOperations } from '../composables/useOperations'

provideOperations()
const { collapsed, toggle } = useSidebarState()
const route = useRoute()
const connectOpen = ref(false)
const helpOpen = ref(false)
let connectInvoker: HTMLElement | null = null
function openConnect(event: MouseEvent) { connectInvoker = event.currentTarget as HTMLElement; connectOpen.value = true }
watch(connectOpen, async open => { if (!open) { await nextTick(); connectInvoker?.focus() } })
let helpInvoker: HTMLElement | null = null
function openHelp(event: MouseEvent) { helpInvoker = event.currentTarget as HTMLElement; helpOpen.value = true }
watch(helpOpen, async open => { if (!open) { await nextTick(); helpInvoker?.focus() } })
const mainId = useId()
const { data: registry } = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
const workspace = computed(() => registry.value?.workspace || null)
const chipText = computed(() => workspace.value ? `${workspace.value.name} · ${workspace.value.skillCount} ${workspace.value.skillCount === 1 ? 'Skill' : 'Skills'}` : 'Local workspace')
const chipTitle = computed(() => workspace.value?.name || 'Local workspace')
const links = [
  { to: '/', label: 'Skills', icon: 'i-lucide-book-open' },
  { to: '/packs', label: 'Packs', icon: 'i-lucide-layers' },
  { to: '/audit', label: 'Installations', icon: 'i-lucide-monitor' },
  { to: '/ingest', label: 'Inbox', icon: 'i-lucide-inbox' }
]
const inboxReview = computed(() => route.path === '/' && route.query.review === '1')
const active = (to: string) => inboxReview.value ? to === '/ingest' : to === '/' ? route.path === '/' || route.path.startsWith('/skills/') : route.path === to
const pageTitle = computed(() => inboxReview.value ? 'Inbox review' : route.path === '/skills/import' ? 'Bring installed Skills' : route.path.startsWith('/audit/') ? String(route.params.name || 'Compare Skill') : route.path.startsWith('/skills/') ? 'Skill details' : links.find(link => active(link.to))?.label || 'Pitbox')
useHead({ title: computed(() => `${pageTitle.value} · Pitbox`) })
</script>

<template>
  <div class="sb-shell" :class="{ 'is-collapsed': collapsed }">
    <a class="sb-skip-link" :href="`#${mainId}`">Skip to content</a>
    <aside id="pitbox-sidebar" class="sb-sidebar">
      <NuxtLink to="/" class="sb-brand" aria-label="Pitbox home">
        <span class="sb-brandmark"><UIcon name="i-lucide-boxes" class="size-6" /></span>
        <span class="sb-sidebar-label">Pitbox</span>
      </NuxtLink>
      <nav class="sb-nav" aria-label="Main navigation">
        <UTooltip v-for="link in links" :key="link.to" :text="link.label" :disabled="!collapsed">
        <NuxtLink
          :to="link.to"
          class="sb-nav-item"
          :class="{ 'is-active': active(link.to) }"
          :aria-label="link.label"
          :aria-current="active(link.to) ? 'page' : 'false'"
        >
          <UIcon :name="link.icon" class="size-4" /><span class="sb-sidebar-label">{{ link.label }}</span>
        </NuxtLink>
        </UTooltip>
      </nav>
      <div class="sb-sidebar-footer">
        <UTooltip text="Guide and status legend" :disabled="!collapsed"><UButton icon="i-lucide-circle-help" color="neutral" variant="ghost" :label="collapsed ? undefined : 'Guide and legend'" aria-label="Guide and status legend" @click="openHelp" /></UTooltip>
        <UTooltip text="Connect agents" :disabled="!collapsed"><UButton icon="i-lucide-plug" color="neutral" variant="ghost" :label="collapsed ? undefined : 'Connect agents'" aria-label="Connect agents" @click="openConnect" /></UTooltip>
        <small class="sb-sidebar-label">Local workspace · Private by default</small>
      </div>
    </aside>
    <div class="sb-content">
      <header class="sb-topbar sb-page-container flex-wrap">
        <UButton :icon="collapsed ? 'i-lucide-panel-left-open' : 'i-lucide-panel-left-close'" color="neutral" variant="ghost" :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'" :aria-expanded="!collapsed" aria-controls="pitbox-sidebar" @click="toggle" />
        <h1>{{ pageTitle }}</h1>
        <StatusBadge color="warning" icon="i-lucide-flask-conical" data-testid="app-alpha" title="The local app is an alpha: it may change in any release">Alpha</StatusBadge>
        <div class="sb-topbar-context" :title="chipTitle">
          <UIcon name="i-lucide-hard-drive" class="size-4" />{{ chipText }}
        </div>
        <UColorModeButton color="neutral" variant="ghost" />
        <UButton class="md:hidden" icon="i-lucide-plug" color="neutral" variant="ghost" aria-label="Connect agents" @click="openConnect" />
        <ActionsOperationCenter />
      </header>
      <main :id="mainId" class="sb-main sb-page-container" tabindex="-1"><slot /></main>
    </div>
    <AgentConnectDialog v-model:open="connectOpen" />
    <HelpCenterDialog v-if="helpOpen" v-model:open="helpOpen" />
  </div>
</template>
