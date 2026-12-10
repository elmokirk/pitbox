<script setup lang="ts">
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import { useOperations } from '../../composables/useOperations'
import PackMemberTable from './PackMemberTable.vue'
import type { Pack, RegistrySkill } from '#shared/types/pitbox'
import { PACK_NAME_PATTERN, PACK_NAME_GUIDANCE, isValidPackName } from '../../utils/packWizard'
import { toggleItem } from '../../utils/view/toggleItem'
const props = defineProps<{ pack: Pack | null; skills: RegistrySkill[]; initialMembers: string[]; busy: boolean }>()
const emit = defineEmits<{ save: [pack: Pack, editing: boolean]; cancel: []; members: [names: string[]] }>()
const { current } = useOperations()
const name = ref(props.pack?.name || '')
const nameTouched = ref(false)
const nameError = computed(() => isValidPackName(name.value) ? '' : PACK_NAME_GUIDANCE)
const description = ref(props.pack?.description || '')
const members = ref<string[]>([...(props.pack?.members || props.initialMembers)])
const missing = computed(() => members.value.filter(member => !props.skills.some(skill => skill.name === member)))
function toggle(member: string) { members.value = toggleItem(members.value, member); emit('members', [...members.value]) }
function save() { if (!current.value && !props.busy && isValidPackName(name.value) && members.value.length) emit('save', { name: name.value.trim(), description: description.value, members: [...members.value] }, !!props.pack) }
</script>
<template>
  <form class="grid gap-5" @submit.prevent="save">
    <div class="grid gap-4"><UFormField label="Pack name" :description="PACK_NAME_GUIDANCE" :error="nameTouched && nameError ? nameError : undefined" required><UInput v-model="name" class="w-full" :pattern="PACK_NAME_PATTERN" :title="PACK_NAME_GUIDANCE" :maxlength="128" @blur="nameTouched = true" :readonly="!!pack" placeholder="your-pack" /></UFormField><UFormField label="Description"><UInput v-model="description" class="w-full" placeholder="What belongs in this pack?" /></UFormField></div>
    <PackMemberTable v-model="members" :skills="skills" :busy="busy" @update:model-value="emit('members', $event)" />
    <div v-if="missing.length" class="sb-notice"><p>Missing members stay listed. Remove them to repair this pack:</p><UButton v-for="member in missing" :key="member" color="neutral" variant="link" icon="i-lucide-x" :label="member" @click="toggle(member)" /></div>
    <p class="text-xs text-muted">A pack saves membership only. It does not install, activate or delete its Skills.</p>
    <div class="flex justify-end gap-2"><UButton type="button" color="neutral" variant="outline" label="Cancel" @click="emit('cancel')" /><WorkspaceActionTooltip write v-slot="{ busy: operationBusy }"><UButton type="submit" :disabled="operationBusy || busy || !isValidPackName(name) || !members.length" :label="pack ? 'Review changes' : 'Review new pack'" /></WorkspaceActionTooltip></div>
  </form>
</template>
<style scoped>
.members { max-height: 280px; overflow: auto; border: 1px solid var(--sb-line); border-radius: var(--sb-radius); padding: 8px; }
.member-row { padding: 7px; border-radius: 4px; overflow-wrap: anywhere; }
.member-row:hover { background: var(--sb-hover); }
</style>
