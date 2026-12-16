import fs from 'node:fs';
import {removePath} from './lib/fs-safe.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {requireOwnerTerms,assertUiEntry,reportLeakFindings,parsePackManifest} from './lib/pack-ui-checks.mjs';
import {leakScan,readDenyTerms,DEFAULT_DENY_TERMS_FILE} from './commands/export.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const npm=process.env.npm_execpath;
const buildNode=process.env.PITBOX_BUILD_NODE||process.execPath;
if(!npm||!fs.existsSync(npm))throw new Error('Run this build with npm pack.');
function run(entry,args,capture=false){
  const env={...process.env,PATH:`${path.dirname(buildNode)}${path.delimiter}${process.env.PATH}`,NUXT_TELEMETRY_DISABLED:'1'};
  delete env.npm_config_dry_run; // A pack preview still needs a real locked install/build.
  const result=spawnSync(buildNode,[entry,...args],{cwd:root,env,encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024,stdio:capture?'pipe':['ignore',2,2],shell:false,windowsHide:true});
  if(result.status!==0)throw new Error(`UI packaging step failed (${result.status ?? 'unavailable'}).${capture?' See npm diagnostics.':''}`);
  return result.stdout;
}
const denyTerms=readDenyTerms(path.join(root,DEFAULT_DENY_TERMS_FILE));
requireOwnerTerms(denyTerms);
if(!fs.existsSync(path.join(root,'ui','node_modules','nuxt','package.json')))run(npm,['ci','--prefix','ui','--no-audit','--no-fund']);
// Remove the old entry first: a killed build cannot leave a stale runnable server.
removePath(path.join(root,'ui','.output'),{recursive:true,force:true});
run(path.join(root,'ui','scripts','check.mjs'),['build']);
assertUiEntry(path.join(root,'ui','.output'));
const {buildNotices}=await import('./build-third-party-notices.mjs');
if(fs.readFileSync(path.join(root,'THIRD-PARTY-NOTICES.md'),'utf8')!==await buildNotices())throw new Error('Third-party notices changed; regenerate and review THIRD-PARTY-NOTICES.md before packing.');
// Nitro's build timestamp is tooling metadata, unnecessary in the runtime package.
removePath(path.join(root,'ui','.output','nitro.json'),{force:true});
const packed=parsePackManifest(run(npm,['pack','--dry-run','--ignore-scripts','--json'],true));
if(packed.size>=6000000||packed.unpackedSize>=6000000)throw new Error('Package must stay below 6 MB packed and unpacked.');
if(!packed.files.some(file=>file.path==='ui/.output/server/index.mjs'))throw new Error('Packed UI entry is missing.');
if(packed.files.some(file=>file.path.startsWith('ui/')&&!file.path.startsWith('ui/.output/')))throw new Error('Only built UI files may enter the npm package.');
if(packed.files.some(file=>file.path.includes('/node_modules/')))throw new Error('UI runtime dependencies must be bundled, not linked.');
const emailAllow=[];
// Reviewed false positive: an email-shaped token in entities' packed HTML decode table.
const trieToken=['z','aPeb95Si.ebcpputyvjB'].join('@');
emailAllow.push({glob:'ui/.output/public/_nuxt/*.js',addresses:[trieToken]});
// Any server chunk that bundles the Markdown renderer carries it (chunk names follow the importing component).
emailAllow.push({glob:'ui/.output/server/chunks/**/*.mjs',addresses:[trieToken]});
const scan=leakScan(packed.files.map(file=>({rel:file.path,abs:path.join(root,file.path)})),{denyTerms,emailAllow,productAttribution:true});
if(scan.errors.length){
  reportLeakFindings(scan.errors);
  throw new Error(`Package leak scan failed (${scan.errors.length} findings).`);
}
console.error(`[pack-ui] ${packed.size} bytes packed, ${packed.unpackedSize} bytes unpacked; leak scan clean (${denyTerms.length} owner deny terms).`);
