// export product: copy the allowlisted product layer (L1) into a fresh directory, then leak-scan it.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {root,fail,GIT_BIN,report,emitFailure} from '../lib/cli/core.mjs';

export const ALLOWLIST_FILE='export-allowlist.txt';
// Gitignored (private/local/**): owner names, handles and company terms never live in shipped code.
export const DEFAULT_DENY_TERMS_FILE=path.join('private','local','export-deny-terms.txt');

// Instance (L2) paths that may never appear in a product tree, even if the allowlist names them.
const NEVER_PATHS=[
  /^(skills|ingest|private|planning|agents|evals)\//,
  /^registry\/(skills\.yaml|packs\.yaml|operations\.jsonl|install-status\.json|harness-audit\.json|pitbox\.settings\.json|scan-state\.(json|lock)|_requests\/)/,
  /^(REPO_MAP\.md|QA\.md)$/,/^CHECKSUMS/,/(^|\/)(\.git|node_modules)(\/|$)/
];
const PLACEHOLDER_USER=/^(you|your-[a-z-]+|user|username|name|runner|example|public|shared|default|<[^>]*>)$/i;
const HOME_PATHS=[
  /[A-Za-z]:\\{1,2}Users\\{1,2}([^\\\s"'`<>/]+)/g,
  /\/Users\/([A-Za-z0-9._-]+)/g,
  /\/home\/([A-Za-z0-9._-]+)/g
];
const EMAIL=/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const EMAIL_OK=address=>/^(no-?reply|git)@/i.test(address)||/@(example\.(com|org|net)|[^@]*\.(test|invalid|example|localhost)|users\.noreply\.github\.com)$/i.test(address);
export const SECRETS=[
  ['private-key',/-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['aws-key',/\bAKIA[0-9A-Z]{16}\b/],
  ['github-token',/\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{22,})/],
  ['api-key',/\bsk-(ant-)?[A-Za-z0-9_-]{20,}/],
  ['slack-token',/\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['google-key',/\bAIza[0-9A-Za-z_-]{35}\b/],
  ['npm-token',/\bnpm_[A-Za-z0-9]{36}\b/]
];

function globRegex(glob){
  if(!/[*?]/.test(glob))return new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g,'\\$&').replace(/\/$/,'')}(/.*)?$`);
  const body=glob.replace(/[.+^${}()|[\]\\]/g,'\\$&')
    .replace(/\*\*\//g,'\u0000').replace(/\*\*/g,'\u0001').replace(/\*/g,'[^/]*').replace(/\?/g,'[^/]')
    .replace(/\u0000/g,'(?:.*/)?').replace(/\u0001/g,'.*');
  return new RegExp(`^${body}$`);
}

// Allowlist syntax: one glob per line; "!glob" removes; "source -> target" copies one file under a new path;
// "scan-allow glob" turns deny-term hits into warnings; "#" comments.
export function readAllowlist(file){
  const list={include:[],exclude:[],scanAllow:[],rename:[]};
  for(const raw of fs.readFileSync(file,'utf8').split(/\r?\n/)){
    const line=raw.replace(/(^|\s)#.*$/,'').trim();
    if(!line)continue;
    if(line.startsWith('scan-allow '))list.scanAllow.push(line.slice(11).trim());
    else if(line.startsWith('!'))list.exclude.push(line.slice(1).trim());
    else if(line.includes(' -> '))list.rename.push(line.split(' -> ').map(part=>part.trim()));
    else list.include.push(line);
  }
  return list;
}

export function readDenyTerms(file){
  if(!file||!fs.existsSync(file))return [];
  return fs.readFileSync(file,'utf8').split(/\r?\n/).map(t=>t.replace(/#.*$/,'').trim().toLowerCase()).filter(Boolean);
}

// Fingerprints pin the already-approved public values without adding author copies
// outside the six attribution locations. Changing metadata cannot expand this policy.
const AUTHOR_HASH='98b3a5f41604f24ecc8364e4a00b04e5321d493eaad0defa697d4d67afcf912f';
const HOLDER_HASH='13b174d2ba145dc42d75e91b936518b437cff34fd48140553c87a0556c5595a9';
const COPYRIGHT_HASH='60111ec48141299a75d3f3b6b972cf9f91a226007a32a617a74d91b8bccb80f9';
// Exact reviewed upstream licence bytes only. A changed notice gets no email exception;
// paths, secrets and owner deny terms are still checked even for these exact bytes.
const THIRD_PARTY_NOTICES_HASH='563950d0ce00ccfdb8f0c42bc53b1f22ee7abb509fb6b1c3b6e534830fec236a';
const PRODUCT_ATTRIBUTION=new Map([
  ['package.json',[['author'],AUTHOR_HASH]],
  ['.claude-plugin/marketplace.json',[['owner','name'],HOLDER_HASH]],
  ['plugins/claude-code/.claude-plugin/plugin.json',[['author','name'],HOLDER_HASH]],
  ['plugins/codex/.codex-plugin/plugin.json',[['author','name'],HOLDER_HASH]],
  ['plugins/hermes/plugin.json',[['author','name'],HOLDER_HASH]]
]);
const fingerprint=value=>createHash('sha256').update(value).digest('hex');

// Only the deny-term view omits approved attribution; exported bytes and all other
// safety checks remain unchanged. Preserve line positions for useful diagnostics.
function attributionScanText(rel,text){
  if(rel==='LICENSE')return text.split('\n').map(line=>fingerprint(line.replace(/\r$/,''))===COPYRIGHT_HASH?'':line).join('\n');
  const rule=PRODUCT_ATTRIBUTION.get(rel);
  if(!rule)return text;
  try{
    const [keys,expected]=rule;
    const value=keys.reduce((object,key)=>object?.[key],JSON.parse(text));
    if(typeof value!=='string'||fingerprint(value)!==expected)return text;
    // In valid JSON, every quoted token is a key or string value. Requiring one
    // occurrence makes replacement unambiguous, including duplicate-key inputs.
    const matches=[...text.matchAll(/"(?:[^"\\]|\\.)*"/g)].filter(match=>JSON.parse(match[0])===value);
    if(matches.length!==1)return text;
    const [match]=matches;
    return text.slice(0,match.index)+' '.repeat(match[0].length)+text.slice(match.index+match[0].length);
  }catch{return text;} // Invalid metadata gets no attribution allowance.
}

function trackedFiles(source){
  const run=spawnSync(GIT_BIN,['-C',source,'ls-files','-z'],{encoding:'utf8',maxBuffer:256*1024*1024});
  if(run.status!==0)fail(`export product needs a Git checkout as source (git ls-files failed: ${String(run.stderr||run.error?.message||'').trim()})`);
  return run.stdout.split('\0').filter(Boolean).filter(rel=>fs.existsSync(path.join(source,rel))&&fs.statSync(path.join(source,rel)).isFile());
}

// Returns [{rel (path in the export), src (path in the source)}], sorted by export path.
export function selectFiles(source,list){
  const tracked=trackedFiles(source);
  const include=list.include.map(g=>[g,globRegex(g)]);
  const exclude=list.exclude.map(globRegex);
  const files=tracked.filter(rel=>include.some(([,re])=>re.test(rel))&&!exclude.some(re=>re.test(rel)));
  const unmatched=include.filter(([,re])=>!files.some(rel=>re.test(rel))).map(([g])=>g);
  const entries=files.map(rel=>({rel,src:rel}));
  for(const [src,rel] of list.rename){
    if(!tracked.includes(src))fail(`Allowlist maps a missing or untracked source: ${src} -> ${rel}`);
    entries.push({rel,src});
  }
  return {entries:entries.sort((a,b)=>a.rel<b.rel?-1:a.rel>b.rel?1:0),unmatched};
}

// Scans files ({rel,abs}) for L2 paths, home paths, e-mail addresses, secrets and deny terms.
export function leakScan(entries,{denyTerms=[],scanAllow=[],allowSkillPaths=false,emailAllow=[],productAttribution=false}={}){
  const errors=[],warnings=[];
  const allow=scanAllow.map(globRegex);
  // Whole-word, case-insensitive: hashes and base64 in lock files must not trip short terms.
  const terms=denyTerms.map(term=>new RegExp(`(?<![a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?![a-z0-9])`,'i'));
  const hit=(code,where,detail)=>errors.push({code,message:`${where}: ${detail}`});
  for(const {rel,abs,bytes} of entries){
    const scanPath=allowSkillPaths&&rel.startsWith('skills/')?rel.slice(7):rel;
    if(NEVER_PATHS.some(re=>re.test(scanPath)))hit('leak-l2-path',rel,'instance (L2) path in product tree');
    if(terms.some(re=>re.test(rel)))hit('leak-deny-term',rel,'deny term in file path');
    const buffer=bytes??fs.readFileSync(abs);
    if(buffer.includes(0))continue;
    const text=buffer.toString('utf8'),lines=text.split('\n');
    const upstreamNotices=rel==='THIRD-PARTY-NOTICES.md'&&fingerprint(text)===THIRD_PARTY_NOTICES_HASH;
    const termLines=productAttribution?attributionScanText(rel,text).split('\n'):lines;
    const termAllowed=allow.some(re=>re.test(rel));
    lines.forEach((line,index)=>{
      const where=`${rel}:${index+1}`;
      for(const re of HOME_PATHS)for(const match of line.matchAll(re))if(!PLACEHOLDER_USER.test(match[1]))hit('leak-home-path',where,match[0]);
      for(const [address] of line.matchAll(EMAIL))if(!EMAIL_OK(address)&&!upstreamNotices&&!emailAllow.some(rule=>globRegex(rule.glob).test(rel)&&rule.addresses.includes(address)))hit('leak-email',where,address);
      for(const [kind,re] of SECRETS){const match=line.match(re);if(match)hit('leak-secret',where,`${kind} ${match[0].slice(0,6)}...`);}
      for(const re of terms){
        if(!re.test(termLines[index]))continue;
        if(termAllowed)warnings.push({type:'deny-term-allowed',message:`${where}: deny term allowed by scan-allow`});
        else hit('leak-deny-term',where,'deny term');
      }
    });
  }
  return {errors,warnings};
}

function walk(dir,base=dir){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const abs=path.join(dir,entry.name);
    return entry.isDirectory()?walk(abs,base):[{rel:path.relative(base,abs).replaceAll(path.sep,'/'),abs}];
  });
}

// The public tree is checked out with LF: text files are written with LF,
// so a CRLF working tree exports LF. Binary files (NUL byte) and content that is not
// valid UTF-8 are copied byte for byte.
function exportBytes(bytes,rel){
  if(rel==='THIRD-PARTY-NOTICES.md')return bytes; // Verbatim upstream licence texts.
  if(!bytes.includes(13)||bytes.includes(0))return bytes;
  const text=bytes.toString('utf8');
  if(!Buffer.from(text,'utf8').equals(bytes))return bytes;
  return Buffer.from(text.replace(/\r+\n/g,'\n'),'utf8');
}

const insideOrEqual=(parent,child)=>{const rel=path.relative(parent,child);return rel===''||!rel.startsWith('..')&&!path.isAbsolute(rel);};

function resolveTarget(out){
  const wanted=path.resolve(String(out));
  const parent=path.dirname(wanted);
  if(!fs.existsSync(parent))fail(`--out parent directory does not exist: ${parent}`);
  const target=path.join(fs.realpathSync.native(parent),path.basename(wanted));
  if(insideOrEqual(fs.realpathSync.native(root),target))fail(`--out must be outside the source repository (refused: ${target})`);
  if(fs.existsSync(target)){
    const stat=fs.lstatSync(target);
    if(stat.isSymbolicLink()||!stat.isDirectory())fail(`--out exists and is not a plain directory: ${target}`);
    if(fs.readdirSync(target).length)fail(`--out must be empty or absent (refused non-empty: ${target})`);
  }
  return target;
}

export async function exportProductCommand(sub,opts){
  if(sub!=='product'||!opts.out)fail('Usage: pitbox export product --out <dir> [--deny-terms <file>] [--json] [--yes]');
  const target=resolveTarget(opts.out);
  const allowlistPath=path.join(root,ALLOWLIST_FILE);
  if(!fs.existsSync(allowlistPath))fail(`Allowlist missing: ${ALLOWLIST_FILE}`);
  const list=readAllowlist(allowlistPath);
  const termsFile=opts.denyTerms?path.resolve(String(opts.denyTerms)):path.join(root,DEFAULT_DENY_TERMS_FILE);
  if(opts.denyTerms&&!fs.existsSync(termsFile))fail(`--deny-terms file not found: ${termsFile}`);
  const denyTerms=readDenyTerms(termsFile);
  const {entries,unmatched}=selectFiles(root,list);
  const warnings=unmatched.map(g=>({type:'allowlist-unmatched',message:`allowlist pattern matched no tracked file: ${g}`}));
  if(!denyTerms.length)warnings.push({type:'no-deny-terms',message:`no deny terms configured (${DEFAULT_DENY_TERMS_FILE} or --deny-terms); names and handles were not checked`});
  // glob's locked upstream deprecation notice includes its maintainer contact.
  // This exception covers that exact public address in that lockfile only.
  const scanOptions={denyTerms,scanAllow:list.scanAllow,productAttribution:true,emailAllow:[{glob:'ui/package-lock.json',addresses:[['i','izs.me'].join('@')]}]};
  const preview=leakScan(entries.map(({rel,src})=>({rel,abs:path.join(root,src)})),scanOptions);
  const data={out:target,allowlist:ALLOWLIST_FILE,files:entries.length,deny_terms:denyTerms.length,paths:entries.map(e=>e.rel)};
  const plan=[{type:'write',target,detail:`${entries.length} allowlisted file(s), no Git history`}];
  if(preview.errors.length){
    if(opts.json)return emitFailure('export product',preview.errors,{plan,warnings:[...warnings,...preview.warnings],data});
    for(const error of preview.errors)console.error(`LEAK ${error.message}`);
    fail(`FAIL leak scan: ${preview.errors.length} finding(s); nothing was written.`);
  }
  if(!opts.yes){
    const lines=[`PLAN write ${entries.length} allowlisted file(s) to ${target}`,...warnings.map(w=>`WARN ${w.message}`),
      'Leak scan over the sources: clean. Preview only; rerun with --yes after review.'];
    report(opts,{command:'export product',plan,warnings:[...warnings,...preview.warnings],data},lines);
    return;
  }
  const temp=fs.mkdtempSync(path.join(path.dirname(target),'.pitbox-export-'));
  try{
    for(const {rel,src} of entries){
      const source=path.join(root,src),destination=path.join(temp,rel);
      fs.mkdirSync(path.dirname(destination),{recursive:true});
      fs.writeFileSync(destination,exportBytes(fs.readFileSync(source),rel));
      fs.chmodSync(destination,fs.statSync(source).mode);
    }
    const produced=walk(temp);
    const scan=leakScan(produced,scanOptions);
    if(scan.errors.length){
      fs.rmSync(temp,{recursive:true,force:true});
      if(opts.json)return emitFailure('export product',scan.errors,{warnings,data});
      for(const error of scan.errors)console.error(`LEAK ${error.message}`);
      fail(`FAIL leak scan: ${scan.errors.length} finding(s); nothing was written.`);
    }
    if(fs.existsSync(target))fs.rmdirSync(target);
    fs.renameSync(temp,target);
    data.files=produced.length;
    warnings.push(...scan.warnings);
  }catch(error){
    fs.rmSync(temp,{recursive:true,force:true});
    throw error;
  }
  // No ops-log entry: the export never writes into the source repository.
  report(opts,{command:'export product',actions:[{type:'write',target,result:'written'}],warnings,data},
    [`PASS exported ${data.files} file(s) to ${target}; leak scan clean.`,...warnings.map(w=>`WARN ${w.message}`)]);
}
