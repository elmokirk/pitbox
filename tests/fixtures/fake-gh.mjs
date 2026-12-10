// Offline stand-in for the GitHub CLI: records argv, prints a token on auth status (it must never surface in Pitbox output)
// creates a local bare remote for repo create (FAKE_GH_CREATE=partial creates it, then fails like an interrupted create)
// and answers repo view for remotes it created. Wired through the PITBOX_GH_CLI debug seam.
import fs from 'node:fs';
import path from 'node:path';

export const TOKEN='gho_fixtureSecretToken123';
const FAKE_GH=String.raw`const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const args=process.argv.slice(2);fs.appendFileSync(process.env.FAKE_GH_LOG,JSON.stringify(args)+'\n');
if(args[0]==='auth'){if(process.env.FAKE_GH_AUTH==='fail'){console.error('You are not logged into any GitHub hosts.');process.exit(1);}console.log('Logged in to github.com\n  Token: '+process.env.GH_TOKEN);process.exit(0);}
const remote=args[0]==='repo'?path.join(process.env.FAKE_GH_REMOTES,...String(args[2]).split('/')):'';
if(args[0]==='repo'&&args[1]==='view'){
  if(!fs.existsSync(remote)){console.error('GraphQL: Could not resolve to a Repository');process.exit(1);}
  console.log(JSON.stringify({url:remote,visibility:fs.readFileSync(remote+'.visibility','utf8').toUpperCase()}));process.exit(0);
}
if(args[0]==='repo'&&args[1]==='create'){
  const source=args[args.indexOf('--source')+1];
  if(process.env.FAKE_GH_CREATE==='fail'){console.error('HTTP 422: name already exists on this account');process.exit(1);}
  fs.mkdirSync(remote,{recursive:true});execFileSync('git',['init','-q','--bare','-b','main',remote]);
  fs.writeFileSync(remote+'.visibility',args.includes('--public')?'public':'private');
  if(process.env.FAKE_GH_CREATE==='partial'){console.error('error connecting to api.github.com');process.exit(1);}
  execFileSync('git',['-C',source,'remote','add','origin',remote]);execFileSync('git',['-C',source,'push','-q','-u','origin','HEAD:refs/heads/main']);
  console.log('https://github.com/'+args[2]);process.exit(0);
}
process.exit(2);`;

export function fakeGh(f){
  const log=path.join(f.base,'gh.log'),remotes=path.join(f.base,'remotes'),fake=path.join(f.base,'fake-gh.cjs');
  fs.writeFileSync(fake,FAKE_GH);
  Object.assign(f.env,{PITBOX_GH_CLI:fake,FAKE_GH_LOG:log,FAKE_GH_REMOTES:remotes,GH_TOKEN:TOKEN,PITBOX_CACHE_DIR:path.join(f.base,'cache')});
  return {log,remotes};
}
