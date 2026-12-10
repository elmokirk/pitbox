// Provider-neutral publish hosts. Each adapter implements {check, create, lookup, push, url}; only GitHub ships.
// Processes run from argument arrays without a shell. Pitbox never reads, prints or stores credentials:
// the host CLI owns sign-in, and its output is discarded or redacted.
import {spawnSync} from 'node:child_process';

// One rule for publish and export: owner and name start with a letter or digit.
const REPO=/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const TIMEOUT=2*60*1000;
const hostError=(code,message,hint)=>Object.assign(new Error(message),{code,hint});
// Keep only the last line of host output and mask anything that looks like a token.
const tail=text=>String(text||'').trim().split(/\r?\n/).at(-1)?.replace(/\b(?:gh[pousr]_|github_pat_|glpat-)[A-Za-z0-9_]+/g,'[redacted]').slice(0,200)||'';

export function validateRepo(repo){
  if(typeof repo!=='string'||!REPO.test(repo)||/\.git$/i.test(repo))
    throw hostError('invalid-repo','--repo must be <owner>/<name> with letters, digits, "-", "_" or "." only.','Use a repository name such as your-name/team-tools, then preview again.');
  return repo;
}
export function run(bin,args,{cwd,env}={}){
  return spawnSync(bin,args,{cwd,shell:false,windowsHide:true,encoding:'utf8',timeout:TIMEOUT,maxBuffer:16*1024*1024,
    env:{...process.env,...env,GIT_TERMINAL_PROMPT:'0',GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1'}});
}
export function git(args,cwd,env){
  const result=run('git',args,{cwd,env});
  if(result.status!==0)throw hostError('publish-failed',`git ${args[0]} failed${tail(result.stderr)?`: ${tail(result.stderr)}`:''}`,'Check the Git installation and the repository access, then preview the publish again.');
  return result.stdout.trim();
}
// Commits with the configured Git identity; a machine without one gets the generic Pitbox committer.
export function commitAll(dir,message){
  git(['add','-A'],dir);
  if(!git(['status','--porcelain'],dir))return;
  const first=run('git',['commit','-q','-m',message],{cwd:dir});
  if(first.status!==0)git(['-c','user.name=Pitbox','-c','user.email=pitbox@localhost','commit','-q','-m',message],dir);
}
// PITBOX_GH_CLI is a trusted debug seam (PITBOX_DEBUG=1 only) for offline tests: a Node script that stands in for gh.
function gh(args,cwd){
  const fake=process.env.PITBOX_DEBUG==='1'&&process.env.PITBOX_GH_CLI;
  return fake?run(process.execPath,[fake,...args],{cwd}):run('gh',args,{cwd});
}

export const publishHosts={
  github:{
    label:'GitHub',
    check(){
      const result=gh(['auth','status','--hostname','github.com']);
      if(result.error?.code==='ENOENT')throw hostError('host-unavailable','The GitHub CLI (gh) is not installed.','Install the GitHub CLI from https://cli.github.com, run gh auth login, then preview the publish again.');
      if(result.status!==0)throw hostError('host-unavailable','The GitHub CLI is not signed in to github.com.','Run gh auth login, then preview the publish again.');
    },
    create({repo,visibility,dir}){
      const result=gh(['repo','create',repo,visibility==='public'?'--public':'--private','--source',dir,'--push'],dir);
      if(result.status!==0)throw hostError('publish-failed',`gh repo create failed${tail(result.stderr)?`: ${tail(result.stderr)}`:''}`,'Check that the repository does not exist yet and that gh auth status passes, then preview the publish again.');
    },
    // An existing repository (for example created by an interrupted publish) as {url,visibility}, or null.
    lookup(repo){
      const result=gh(['repo','view',repo,'--json','url,visibility']);
      if(result.status!==0)return null;
      try{const {url,visibility}=JSON.parse(result.stdout);return typeof url==='string'&&url&&!url.startsWith('-')?{url,visibility:String(visibility).toLowerCase()}:null;}catch{return null;}
    },
    push({dir}){git(['push','origin','HEAD:refs/heads/main'],dir);},
    url:repo=>`https://github.com/${repo}`
  }
};
export function publishHost(id='github'){
  const host=Object.hasOwn(publishHosts,id)?publishHosts[id]:null;
  if(!host)throw hostError('host-unsupported',`Unknown publish host "${String(id).slice(0,40)}". Supported hosts: ${Object.keys(publishHosts).join(', ')}.`,`Use --host ${Object.keys(publishHosts)[0]} or omit --host.`);
  return host;
}
