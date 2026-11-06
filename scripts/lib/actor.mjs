// Attribution is a client-reported label, never an authorization decision.
export function resolveActor({env=process.env,client,ui=false,upstream}={}){
  if(client!==undefined){
    const name=typeof client==='string'?client.toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64):'';
    return `mcp:${name||'agent'}`;
  }
  if(upstream!==undefined)return `upstream:${String(upstream).replace(/[^a-z0-9-]/gi,'-').slice(0,64)||'source'}`;
  if(ui||env.PITBOX_UI_BRIDGE==='1'&&env.PITBOX_ACTOR==='pitbox-ui')return 'pitbox-ui';
  const actor=env.PITBOX_ACTOR;
  if(actor===undefined)return 'cli';
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(actor)||actor.length>64||['cli','pitbox-ui'].includes(actor))throw new Error('PITBOX_ACTOR must be non-reserved kebab-case, at most 64 characters');
  return actor;
}
