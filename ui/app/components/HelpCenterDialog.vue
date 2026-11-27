<script setup lang="ts">
import LifecycleBadge from './LifecycleBadge.vue'
import InstallStateLabel from './brand/InstallStateLabel.vue'
import AgentTargetText from './brand/AgentTargetText.vue'
import { HELP_TABS, INSTALLATION_HINTS } from '../utils/helpTopics'
import { LIFECYCLE_HINTS } from '../utils/view/lifecycle'
import { INSTALLATION_STATES } from '../utils/installationHealth'
import { INSTALL_CHIP_LEGEND } from '../utils/view/installChips'
const open = defineModel<boolean>('open', { required: true })
const tab = ref(HELP_TABS[0]!.value)
const sectionId = (id: string) => `help-${id}`
function jump(id: string) { document.getElementById(sectionId(id))?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
const capitalise = (text: string) => text[0]!.toUpperCase() + text.slice(1)
</script>
<template>
  <UModal v-model:open="open" title="Guide and status legend" description="How Pitbox organises your Skills, what each status means and what you can change." :ui="{ content: 'sm:max-w-5xl', body: 'overflow-hidden' }">
    <template #body>
      <UTabs v-model="tab" :items="HELP_TABS" variant="link" :ui="{ list: 'flex-wrap' }">
        <template #content="{ item }">
          <div class="help-layout">
            <nav class="help-nav" :aria-label="`${item.label} sections`">
              <UButton v-for="section in item.sections" :key="section.id" :label="section.title" color="neutral" variant="ghost" size="sm" class="justify-start" @click="jump(section.id)" />
            </nav>
            <div class="help-sections" style="height: min(62vh, 640px); overflow: auto" tabindex="0" :aria-label="item.label">
              <section v-for="section in item.sections" :id="sectionId(section.id)" :key="section.id" class="help-section">
                <h3>{{ section.title }}</h3>
                <p v-for="(paragraph, index) in section.body || []" :key="index">{{ paragraph }}</p>
                <pre v-if="section.code" class="sb-code">{{ section.code }}</pre>
                <dl v-if="section.list" class="help-list">
                  <template v-for="[term, text] in section.list" :key="term"><dt><AgentTargetText v-if="section.id === 'targets'" :text="term" /><template v-else>{{ term }}</template></dt><dd><AgentTargetText v-if="section.id === 'targets'" :text="text" /><template v-else>{{ text }}</template></dd></template>
                </dl>
                <dl v-if="section.legend === 'lifecycle'" class="help-list">
                  <template v-for="(hint, lifecycle) in LIFECYCLE_HINTS" :key="lifecycle"><dt><LifecycleBadge :lifecycle="lifecycle" /></dt><dd>{{ hint }}</dd></template>
                  <dt><LifecycleBadge lifecycle="active" :enabled="false" /></dt><dd>Saved in your workspace. Choose Turn on to make it available for installation.</dd>
                </dl>
                <dl v-if="section.legend === 'installation'" class="help-list">
                  <template v-for="state in INSTALLATION_STATES" :key="state.key"><dt><UBadge :color="state.color" :icon="state.icon" :aria-label="state.aria" :variant="state.color === 'neutral' ? 'outline' : 'subtle'" size="sm">{{ state.label }}</UBadge></dt><dd>{{ INSTALLATION_HINTS[state.key] }}</dd></template>
                </dl>
                <dl v-if="section.legend === 'logos'" class="help-list">
                  <template v-for="entry in INSTALL_CHIP_LEGEND" :key="entry.state"><dt><InstallStateLabel :chip="{ harness: 'claude-code', state: entry.state, text: entry.text }" compact /></dt><dd>{{ capitalise(entry.text) }}</dd></template>
                </dl>
              </section>
            </div>
          </div>
        </template>
      </UTabs>
    </template>
  </UModal>
</template>
<style scoped>
.help-layout { display: grid; grid-template-columns: 12rem minmax(0, 1fr); gap: 24px; margin-top: 16px; }
.help-nav { display: flex; flex-direction: column; gap: 2px; position: sticky; top: 0; align-self: start; }
.help-sections { height: min(62vh, 640px); overflow: auto; padding-right: 8px; }
.help-section { padding-bottom: 20px; margin-bottom: 20px; border-bottom: 1px solid var(--sb-line); scroll-margin-top: 4px; }
.help-section:last-child { border-bottom: 0; }
.help-section h3 { font-weight: 600; margin-bottom: 8px; }
.help-section p { color: var(--sb-muted); font-size: 14px; line-height: 1.6; margin-bottom: 8px; }
.help-list { display: grid; grid-template-columns: minmax(8rem, max-content) minmax(0, 1fr); gap: 10px 16px; font-size: 14px; margin-top: 8px; }
.help-list dt { font-weight: 500; }
.help-list dd { color: var(--sb-muted); }
@media (max-width: 639px) { .help-layout { grid-template-columns: minmax(0, 1fr); } .help-nav { position: static; flex-flow: row wrap; } }
</style>
