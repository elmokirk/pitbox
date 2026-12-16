import {SEARCH_ARGS,DETAIL_ARGS,pluginSearch,pluginSkillDetail,sessionReminder} from '../../../scripts/lib/plugin-tools.mjs';

export default function pitbox(pi){
  pi.on('before_agent_start',(event,ctx)=>{
    const text=sessionReminder(ctx?.cwd,'pi');
    return text?{systemPrompt:`${event.systemPrompt}\n\n${text}`}:undefined;
  });
  for(const [name,label,description,properties,required,run] of [
    ['pitbox_search','Pitbox search','Search the local Pitbox registry; results are not necessarily installed.',SEARCH_ARGS,['query'],pluginSearch],
    ['pitbox_skill_detail','Pitbox Skill detail',
      'Read an active Skill without installing it: full: true for the whole SKILL.md and its files, file for one file.',DETAIL_ARGS,
        ['name'],pluginSkillDetail]
  ])pi.registerTool({name,label,description,parameters:{type:'object',properties,required},
    async execute(_id,args,_signal,_onUpdate,ctx){
      const details=run(args,ctx?.cwd);
      return {content:[{type:'text',text:JSON.stringify(details,null,2)}],details};
    }
  });
}
