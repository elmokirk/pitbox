import {LOCAL_REGISTRY_REMINDER,SEARCH_ARGS,DETAIL_ARGS,pluginSearch,pluginSkillDetail,sessionReminder} from '../../scripts/lib/plugin-tools.mjs';

// OpenCode 1.19 supports plain JSON Schema argument objects; no host SDK dependency.
export const PitboxPlugin=async({directory})=>({
  'experimental.chat.system.transform':async(_input,output)=>{if(sessionReminder(directory))output?.system?.push(LOCAL_REGISTRY_REMINDER);},
  tool:{
    pitbox_search:{description:'Search the Pitbox registry; results may not be installed.',args:SEARCH_ARGS,
      // OpenCode's process.execPath points to its Bun executable, not Node.
      async execute(args){return JSON.stringify(pluginSearch(args,directory,'node'));}},
    pitbox_skill_detail:{description:'Read Skill details and instructions from a current cache or live data; never installs a Skill.',args:DETAIL_ARGS,
      async execute(args){return JSON.stringify(pluginSkillDetail(args,directory));}}
  }
});
