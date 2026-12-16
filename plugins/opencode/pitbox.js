import {SEARCH_ARGS,DETAIL_ARGS,pluginSearch,pluginSkillDetail,sessionReminder} from '../../scripts/lib/plugin-tools.mjs';

const tools={
  pitbox_search:{
    description:'Search the Pitbox registry; results may not be installed.',
    args:SEARCH_ARGS,required:['query'],
    // OpenCode's process.execPath points to its Bun executable, not Node.
    run:(args,directory)=>pluginSearch(args,directory,'node')
  },
  pitbox_skill_detail:{
    description:'Read an active Skill without installing it: full: true for the whole SKILL.md and its files, file for one file.',
    args:DETAIL_ARGS,required:['name'],
    run:pluginSkillDetail
  }
};

const plugin={
  id:'pitbox',
  async setup(ctx){
    const {directory}=ctx.location;
    await ctx.tool.transform(editor=>{
      for(const [name,{description,args,required,run}] of Object.entries(tools)){
        editor.add({
          name,description,input:{type:'object',properties:args,required,additionalProperties:false},
          async execute(input){return {content:JSON.stringify(run(input,directory))};}
        });
      }
    });
    await ctx.session.hook('context',event=>{
      const text=sessionReminder(directory,'opencode');
      if(text)event.system.push({type:'text',text});
    });
  },
  async server({directory}){
    return {
      'experimental.chat.system.transform':async(_input,output)=>{
        const text=sessionReminder(directory,'opencode',{legacyOpenCode:true});
        if(text)output?.system?.push(text);
      },
      tool:Object.fromEntries(Object.entries(tools).map(([name,{description,args,run}])=>[
        name,{description,args,async execute(input){return JSON.stringify(run(input,directory));}}
      ]))
    };
  }
};

export default plugin;
// Pitbox 0.1.0 wrappers re-export this function for OpenCode 1.x.
export const PitboxPlugin=input=>plugin.server(input);
