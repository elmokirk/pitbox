<script setup lang="ts">
const appConfig = useAppConfig()
import type { DropdownMenuItem } from '@nuxt/ui'
import { actionCatalog, type SkillActionContext, type SkillActionSkill } from '../../utils/actionCatalog'
import AgentTargetText from '../brand/AgentTargetText.vue'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
const props = defineProps<{ selected: string[]; skills: SkillActionSkill[]; ctx: Omit<SkillActionContext, 'selected'>; compact?: boolean; extraItems?: DropdownMenuItem[][]; workspaceBlocked?: boolean }>()
type ActionMenuItem = DropdownMenuItem & { slot: 'action'; meta: { title: string; description?: string; icon?: string; capabilities?: string[]; reason?: string; danger?: boolean } }
const items = computed<ActionMenuItem[][]>(() => [...(props.extraItems || []).map(group => group.map((item): ActionMenuItem => ({
  ...item, slot: 'action', meta: { title: item.label || 'Action', description: item.description, icon: item.icon }
}))), actionCatalog.map((action): ActionMenuItem => {
  const state = action.availability(props.selected, props.skills)
  return {
    label: action.title,
    description: action.description,
    icon: action.icon,
    color: action.color,
    disabled: !state.enabled,
    slot: 'action',
    meta: { title: action.title, description: action.description, icon: action.icon, capabilities: action.capabilities, reason: state.reason, danger: action.color === 'error' },
    onSelect: () => { if (state.enabled) action.trigger({ ...props.ctx, selected: [...props.selected] }) }
  }
})])
</script>

<template>
  <WorkspaceActionTooltip :blocked="!!workspaceBlocked" write :row="compact" v-slot="{ busy: operationBusy }">
  <UDropdownMenu :items="items" :disabled="operationBusy || workspaceBlocked" :content="{ align: 'end' }" :ui="{ content: 'w-80 max-w-[calc(100vw-2rem)]', item: 'items-start text-left justify-start' }">
    <UButton :icon="compact ? 'i-lucide-ellipsis' : 'i-lucide-zap'" :trailing-icon="compact ? undefined : appConfig.ui.icons.chevronDown" :label="compact ? undefined : 'Actions'" :color="compact ? 'neutral' : 'primary'" :variant="compact ? 'ghost' : 'solid'" :size="compact ? 'xs' : 'md'" :aria-label="compact ? `Actions for ${selected[0]}` : 'Actions for selected skills'" :disabled="operationBusy || workspaceBlocked" />
    <template #action="{ item }">
      <div class="action-entry w-full text-left" :class="{ disabled: item.disabled, 'text-error': item.meta.danger }" v-bind="item.disabled ? { title: item.meta.reason || 'Not available for this selection' } : {}">
        <UIcon v-if="item.meta.icon" :name="item.meta.icon" class="size-5 shrink-0" />
        <div class="min-w-0">
          <p class="action-title">{{ item.meta.title }}</p>
          <p v-if="item.meta.description" class="action-desc">{{ item.meta.description }}</p>
          <ul v-if="!item.disabled && item.meta.capabilities?.length" class="action-caps">
            <li v-for="cap in item.meta.capabilities" :key="cap">{{ cap }}</li>
          </ul>
          <p v-if="item.disabled && item.meta.reason" class="action-reason">{{ item.meta.reason }}</p>
        </div>
      </div>
    </template>
    <template #item-label="{ item }"><AgentTargetText :text="item.label || ''" /></template>
  </UDropdownMenu>
  </WorkspaceActionTooltip>
</template>

<style scoped>
.action-entry { display: flex; gap: 10px; align-items: flex-start; padding: 6px 4px; }
.action-entry.disabled { opacity: .55; }
.action-title { font-weight: 600; font-size: 13px; }
.action-desc, .action-caps, .action-reason { font-size: 12px; color: var(--sb-muted); margin: 2px 0 0; }
.action-caps { list-style: none; padding: 0; display: grid; gap: 2px; }
.action-reason { font-style: italic; }
</style>
