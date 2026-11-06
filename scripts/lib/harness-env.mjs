import path from 'node:path';

// Resolve before npm changes cwd; planning and the installer must see the same paths.
export function resolveHarnessEnv(env=process.env,cwd=process.cwd()){
  const resolved={...env};
  for(const key of ['CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME']){
    const value=key==='CLAUDE_CONFIG_DIR'?env[key]?.trim():env[key];
    if(value)resolved[key]=path.resolve(cwd,value);
  }
  return resolved;
}
