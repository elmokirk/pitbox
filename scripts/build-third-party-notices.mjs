// Offline attribution for code in the existing UI build, never the entire toolchain.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {promisify} from 'node:util';

const readFile=promisify(fs.readFile);
const root=fileURLToPath(new URL('..',import.meta.url));
const ui=path.join(root,'ui');
const output=path.join(ui,'.output');
// Reuse Nuxt's installed JavaScript tokenizer; do not guess literals with regexes.
const {tokenizer}=createRequire(path.join(ui,'package.json'))('acorn');
const compare=(a,b)=>a<b?-1:a>b?1:0;
function files(dir){
  if(!fs.existsSync(dir))return [];
  return fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>compare(a.name,b.name)).flatMap(entry=>{
    if(entry.isDirectory())return ['node_modules','.git','test','tests','docs'].includes(entry.name)?[]:files(path.join(dir,entry.name));
    return entry.isFile()?[path.join(dir,entry.name)]:[];
  });
}
function literals(text,identifiers=false){
  const values=[];
  try{
    for(const token of tokenizer(text,{ecmaVersion:'latest',sourceType:'module',allowHashBang:true})){
      if(['string','template'].includes(token.type.label)){
        values.push(token.value);
        // Nitro serializes selected Iconify data as JSON inside a JS string.
        if(typeof token.value==='string'&&/^(?:\[|{)/.test(token.value.trim())){
          try{
            const pending=[JSON.parse(token.value)];
            while(pending.length){
              const value=pending.pop();
              if(typeof value==='string')values.push(value);
              else if(value&&typeof value==='object')pending.push(...Object.values(value));
            }
          }catch{ /* Most bracket-prefixed strings are not serialized JSON. */ }
        }
      }
      if(token.type.label==='regexp')values.push(token.value.pattern);
      if(identifiers&&token.type.label==='name'&&token.value.length>=12)values.push(`identifier:${token.value}`);
    }
  }catch{ /* Some package sources use TypeScript or Vue syntax; keep proven tokens only. */ }
  return values.filter(value=>typeof value==='string'&&value.trim().length>=16);
}

export async function buildNotices(){
  if(!fs.existsSync(path.join(output,'server/index.mjs')))throw new Error('Build the UI before generating third-party notices.');
  const bundleFiles=[...files(path.join(output,'public/_nuxt')),...files(path.join(output,'server'))].filter(file=>/\.(?:[cm]?js|css)$/.test(file));
  const bundle=new Set(bundleFiles.flatMap(file=>literals(fs.readFileSync(file,'utf8'),true)));
  const lock=JSON.parse(fs.readFileSync(path.join(ui,'package-lock.json'),'utf8'));
  const direct=JSON.parse(fs.readFileSync(path.join(ui,'package.json'),'utf8')).dependencies;
  async function loadPackage([relative,locked]){
    const dir=path.join(ui,relative),manifest=path.join(dir,'package.json');
    if(!relative||locked.dev||!fs.existsSync(manifest)||relative.includes('@fontsource'))return null;
    const pkg=JSON.parse(await readFile(manifest,'utf8'));
    if(pkg.version!==locked.version)throw new Error(`Installed version differs from UI lock: ${pkg.name}`);
    return {dir,pkg,hits:new Set()};
  }
  // Validate manifests with at most eight reads, retaining lock order.
  // The lock's production flag is a cross-check, never an inclusion signal.
  const entries=Object.entries(lock.packages);
  const scanned=new Array(entries.length);
  let next=0;
  await Promise.all(Array.from({length:8},async()=>{
    while(next<entries.length){
      const index=next++;
      scanned[index]=await loadPackage(entries[index]);
    }
  }));
  const candidates=scanned.filter(Boolean);
  function* sources(){
    for(const candidate of candidates)for(const file of files(candidate.dir)){
      if(/\.(?:[cm]?js|ts|vue|json)$/.test(file)&&!file.endsWith('.d.ts')&&!/(?:package|tsconfig[^/]*)\.json$/.test(file))yield {candidate,file};
    }
  }
  // Share eight source-read slots across files, including within a large package.
  // Traverse lazily; retain every candidate's ownership evidence, including build
  // tools. No cross-run cache or retained source text.
  const pending=sources();
  await Promise.all(Array.from({length:8},async()=>{
    for(const {candidate,file} of pending){
      const source=await readFile(file,'utf8');
      const code=file.endsWith('.vue')?[...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match=>match[1]).join('\n'):source;
      // Small Vue adapters can contain only property names, without long strings.
      const adapter=/^(?:@floating-ui\/vue|@tanstack\/vue-(?:table|virtual)|vue-demi|tslib)$/.test(candidate.pkg.name);
      for(const literal of literals(code,adapter))if(bundle.has(literal))candidate.hits.add(literal);
    }
  }));
  const owners=new Map();
  for(const {pkg,hits} of candidates)for(const hit of hits){
    if(!owners.has(hit))owners.set(hit,new Set());
    owners.get(hit).add(pkg.name);
  }
  const serverManifest=path.join(output,'server/package.json');
  const traces=files(output).filter(file=>file.endsWith('.nft.json'));
  const traced=new Set(fs.existsSync(serverManifest)?Object.keys(JSON.parse(fs.readFileSync(serverManifest,'utf8')).dependencies??{}):[]);
  for(const file of traces)for(const entry of JSON.parse(fs.readFileSync(file,'utf8')).files??[]){
    const name=entry.replaceAll('\\','/').match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1];
    if(name)traced.add(name);
  }
  // Unique literals identify a package's own code; shared literals remain ambiguous
  // for direct runtime packages and dependencies of already identified runtime code.
  // These compile, inspect or launch the app; vendored copies in their own build
  // bundles are not evidence that those tools ship in the application's runtime.
  const buildOnly=/^(?:@babel\/|@eslint|@nuxt\/(?:cli|devtools(?:-.*)?|fonts|kit|schema|telemetry|vite-builder|vite-server)$|@rollup\/|@tailwindcss\/|@unhead\/bundler$|@vercel\/nft$|@vitejs\/|@vue\/(?:compiler-.*|devtools-.*)$|eslint(?:-.*)?$|esbuild$|jiti$|lightningcss(?:-.*)?$|node-forge$|rollup$|rollup-plugin-.*|vite(?:-.*)?$)/;
  const included=new Set();
  for(const candidate of candidates){
    const {pkg,hits}=candidate;
    if(buildOnly.test(pkg.name))continue;
    if(traced.has(pkg.name)||[...hits].some(hit=>owners.get(hit).size===1&&hit.length>=(hit.startsWith('identifier:')?31:24))||pkg.name in direct&&hits.size)included.add(candidate);
  }
  let changed=true;
  while(changed){
    changed=false;
    const dependencies=new Set([...included].flatMap(({pkg})=>Object.keys(pkg.dependencies??{})));
    for(const candidate of candidates)if(!included.has(candidate)&&!buildOnly.test(candidate.pkg.name)&&candidate.hits.size&&dependencies.has(candidate.pkg.name)){
      included.add(candidate);changed=true;
    }
  }
  const packages=[...included].sort((a,b)=>compare(a.pkg.name,b.pkg.name)||compare(a.pkg.version,b.pkg.version));
  for(const name of ['vue','vue-router','markdown-it'])if(!packages.some(({pkg})=>pkg.name===name))throw new Error(`Missing bundled runtime evidence: ${name}`);
  const texts=new Map(),sections=[],seen=new Set();
  for(const {dir,pkg} of packages){
    const identity=`${pkg.name}@${pkg.version}`;
    if(seen.has(identity))continue;
    seen.add(identity);
    const licenses=fs.readdirSync(dir).filter(name=>/^(?:licen[cs]e|copying|notice)(?:[.-].*)?$/i.test(name)&&fs.statSync(path.join(dir,name)).isFile()).sort(compare);
    const links=[];
    for(const name of licenses){
      const bytes=fs.readFileSync(path.join(dir,name));
      const hash=createHash('sha256').update(bytes).digest('hex');
      if(!texts.has(hash))texts.set(hash,{id:texts.size+1,bytes});
      links.push(`[${name}](#license-text-${texts.get(hash).id})`);
    }
    const repo=typeof pkg.repository==='string'?pkg.repository:pkg.repository?.url;
    const repository=repo?(repo.startsWith('http')||repo.startsWith('git+')?repo.replace(/^git\+/,'').replace(/\.git$/,''):`https://github.com/${repo}`):null;
    sections.push(`### ${pkg.name} @ ${pkg.version}\n\nSPDX: ${pkg.license??'NOASSERTION'}${pkg.license?'':' (no SPDX identifier declared)'}\n\n${links.length?`License text: ${links.join(', ')}.`:`This package shipped no licence text.${repository?` Repository: ${repository}.`:''}`}\n`);
  }
  const method=traces.length?'Nitro dependency traces plus bundled code literals, cross-checked against the UI production lockfile':fs.existsSync(serverManifest)?'Server package dependencies plus bundled code literals, cross-checked against the UI production lockfile':'Matching distinctive code literals from installed packages against public/_nuxt and server bundles, cross-checked against the UI production lockfile, with shared-code matches conservatively included for runtime dependencies';
  const header=`# Third-party notices\n\n${method}.\n\nThese notices cover ${seen.size} bundled packages; identical licence file bytes are printed once. Font licences are provided separately in [ui/.output/public/licenses/fonts.txt](ui/.output/public/licenses/fonts.txt).\n\n## Packages\n\n`;
  const body=[...texts.values()].map(({id,bytes})=>`## License text ${id}\n\n\`\`\`text\n${bytes.toString('utf8')}${bytes.at(-1)===10?'':'\n'}\`\`\`\n`).join('\n');
  return header+sections.join('\n')+'\n'+body;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const target=process.argv[2]??path.join(root,'THIRD-PARTY-NOTICES.md');
  fs.writeFileSync(target,await buildNotices());
  console.log('Third-party notices generated.');
}
