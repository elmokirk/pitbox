import {spawnSync} from 'node:child_process';
import {normalizeVersion,compareSemVer,parseSemVer} from './naming.mjs';
import {runNodeCli} from './node-cli.mjs';

export function defaultNpmRunner(cmd,args,opts){return spawnSync(cmd,args,opts);}

export function comparePins(pinned,latest){
  const p=String(pinned??'').trim(),l=String(latest??'').trim();
  if(!p||!l)return{status:'unknown',breaking:false};
  const np=normalizeVersion(p),nl=normalizeVersion(l);
  const c=compareSemVer(np,nl);
  const pp=parseSemVer(np),pl=parseSemVer(nl);
  return{status:c>0?'ahead':c<0?'behind':'match',breaking:Boolean(pp&&pl&&pl.major>pp.major)};
}

const NPM_PACKAGE_NAME=/^(?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/;

export function latestFromNpm(pkg,{run=defaultNpmRunner,timeoutMs=30000}={}){
  if(typeof pkg!=='string'||pkg.length>214||!NPM_PACKAGE_NAME.test(pkg))return{ok:false,error:`invalid npm package name: ${pkg}`};
  // Flags first, then `--`: a name can never be parsed as an npm option.
  const args=['view','--json','--',pkg,'version'];
  const options={encoding:'utf8',timeout:timeoutMs};
  const r=run===defaultNpmRunner?runNodeCli('npm',args,options):run('npm',args,{...options,shell:false});
  if(r.error)return{ok:false,error:`npm view ${pkg} failed: ${r.error.message}`};
  if((r.status??0)!==0){
    const first=String(r.stderr||r.stdout||'').trim().split(/\r?\n/)[0]||'';
    return{ok:false,error:first||`npm view ${pkg} exited ${r.status}`};
  }
  const out=String(r.stdout||'').trim();
  let parsed;
  try{parsed=JSON.parse(out);}catch{
    const m=/"([^"]+)"/.exec(out);
    // RT1-#6: only accept the regex fallback if it looks like a version (HTML/redirect bodies must not leak in as pins)
    if(m&&/^\d+(\.\d+){0,2}[-+.\w]*$/.test(m[1]))return{ok:true,version:m[1]};
    return{ok:false,error:`npm view ${pkg}: unparseable output`};
  }
  const v=Array.isArray(parsed)?parsed[parsed.length-1]:parsed;
  if(typeof v==='string'&&v.trim())return{ok:true,version:v.trim()};
  return{ok:false,error:`npm view ${pkg}: unexpected output`};
}
