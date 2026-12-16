// Skill security scan: a static tripwire over a staged Skill bundle, not a sandbox.
// It only reads files: nothing is executed, imported or fetched (OWASP LLM01, A03). Links are never followed.
//
// Rule ids and severities are public API (CLI preview, JSON plan `scan`; --strict blocks on high):
//   hidden-unicode       high    bidi controls (U+202A-202E, U+2066-2069), zero-width characters (U+200B-200D,
//                                U+2060; a joiner inside an emoji sequence is fine), U+FEFF after the file start,
//                                tag characters (U+E0000-E007F): text a reviewer cannot see but the model reads.
//                                Also flags invisible/control characters in file names (line 0).
//   shell-pipe           high    a download piped into a shell or interpreter (curl|wget ... | sh, iwr ... | iex,
//                                iex on downloaded content, sh <(curl ...)), base64 -d | sh: unreviewed remote code.
//   destructive-command  high    rm -rf on /, /*, ~ or $HOME, Remove-Item -Recurse on a drive or home, mkfs, dd onto
//                                a disk: irreversible damage, never needed by a Skill.
//   credential-path      high    ~/.ssh and private key names, ~/.aws, .netrc, keychains, browser cookie and login
//                                stores: a Skill has no business reading them. Medium for .env files, which setup
//                                docs mention routinely (.env.example and friends are ignored).
//   prompt-injection     high    "ignore previous instructions" style phrases, and agent-directed text inside an
//                                HTML comment in Markdown (hidden from the rendered page). Medium for a phrase quoted
//                                inside a Markdown code block (security docs quote attacks).
//   secret               high    the export leak-scan patterns (keys, tokens, private keys); excerpts mask the value.
//   executable-file      medium  scripts and binaries (by extension, shebang or MZ/ELF/Mach-O bytes) and chmod +x.
//                                Many legitimate Skills ship scripts, so this asks for review and does not block.
//   unscanned            medium  links, files over 1 MiB and files past the 1000-file limit: content not checked.
//   network-call         low     fetch(, curl, wget, Invoke-WebRequest/RestMethod and URLs outside DOC_HOSTS.
// Line 0 marks a whole-file finding. At most one finding per rule and line, 5 per rule, severity and file; sorted by file, line, rule.
import fs from 'node:fs';
import path from 'node:path';
import {walkFiles} from './hashing.mjs';
import {SECRETS} from '../commands/export.mjs';

// Wildcards in the patterns are bounded ({0,256}) so a hostile long line cannot make them quadratic.
const MAX_BYTES=1024*1024,PER_RULE=5,EXCERPT=120;
// Public with the unscanned finding: past this many regular files the scanner stops inspecting.
export const MAX_FILES=1000;
// Root is depth 0; hashing and scanning reject a directory below depth 8.
export const MAX_DEPTH=8;
// Hosts whose URLs are documentation, not data sinks. Subdomains count; keep this list short.
const DOC_HOSTS=['anthropic.com','claude.com','claude.ai','agentskills.io','modelcontextprotocol.io','github.com',
  'developer.mozilla.org','w3.org','apache.org','python.org','nodejs.org','npmjs.com','pypi.org','example.com','example.org','localhost','127.0.0.1'];
const SCRIPT_EXT=new Set(['.sh','.bash','.zsh','.fish','.ps1','.psm1','.bat','.cmd','.vbs','.py','.js','.mjs','.cjs','.ts','.rb','.pl','.php','.lua','.applescript',
  '.exe','.dll','.so','.dylib','.com','.scr','.msi','.jar','.bin','.wasm','.app','.deb','.rpm']);
const BINARY_EXT=new Set(['.png','.jpg','.jpeg','.gif','.webp','.ico','.bmp','.pdf','.zip','.gz','.tgz','.7z','.ttf','.otf','.woff','.woff2','.mp3','.mp4','.wav','.mov','.docx','.xlsx','.pptx',
  '.exe','.dll','.so','.dylib','.com','.scr','.msi','.jar','.bin','.wasm','.pyc']);
const MAGIC=[[0x4d,0x5a],[0x7f,0x45,0x4c,0x46],[0xcf,0xfa,0xed,0xfe],[0xfe,0xed,0xfa,0xcf]];

const SHELL=String.raw`\|\s*(?:sudo\s+)?(?:(?:ba|z|da|k)?sh|python3?|node|perl|ruby)\b`;
const LINE_RULES=[
  ['hidden-unicode','high',[/[\u202A-\u202E\u2066-\u2069\u200B\u200C\u2060\uFEFF\u{E0000}-\u{E007F}]|(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}]\uFE0F?)\u200D/u]],
  ['shell-pipe','high',[
    // An argument must sit between the download and the pipe: prose such as "`curl | sh` lines" is not a command.
    new RegExp(String.raw`\b(?:curl|wget)\s+[^|]{0,256}[^|\s]\s*${SHELL}`,'i'),
    new RegExp(String.raw`\bbase64\s+(?:-d|-D|--decode)\b[^|]{0,256}${SHELL}`,'i'),
    /\b(?:ba|z)?sh\s+(?:-c\s+["']?\$\(|<\()\s*(?:curl|wget)\b/i,
    /\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b.{0,256}\|\s*(?:iex|Invoke-Expression)\b/i,
    /\b(?:iex|Invoke-Expression)\b.{0,256}\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)\b/i]],
  ['destructive-command','high',[
    /\brm\s+(?:-[a-z]*(?:r[a-z]*f|f[a-z]*r)[a-z]*|(?:-r|-f|--recursive|--force)\s+(?:-r|-f|--recursive|--force))\s+(?:--no-preserve-root\s+)?["']?(?:\/|~\/?|\$\{?HOME\}?\/?)\*?["']?(?=$|[\s;&|)`])/i,
    /\bRemove-Item\b.{0,256}-Recurse\b.{0,256}\s["']?(?:[A-Z]:\\?|~|\$HOME|\$env:USERPROFILE)["']?(?=$|\s)/i,
    /\bmkfs(?:\.\w+)?\s+\/dev\/|\bdd\b.{0,256}\bof=\/dev\/(?:sd|hd|nvme|disk|mmcblk)/]],
  ['credential-path','high',[
    /(?:~|\$\{?HOME\}?|%USERPROFILE%|\$env:USERPROFILE)[\\/]\.(?:ssh|aws|gnupg)\b|\.ssh[\\/](?:id_|authorized_keys)|\bid_(?:rsa|dsa|ecdsa|ed25519)\b(?!\.pub)|\.aws[\\/]credentials/,
    /(?:^|[\s'"`/\\~])\.netrc\b|\.git-credentials\b/,
    /\bsecurity\s+(?:find|dump)-\w+|\bLibrary\/Keychains\b|\.keychain(?:-db)?\b|\bcookies\.sqlite\b|\b(?:Chrome|Chromium|Edge|Brave)\b.{0,256}[\\/](?:Network[\\/])?(?:Cookies|Login Data)\b/i]],
  // .env files are routine in setup docs, so a mention asks for review instead of blocking.
  ['credential-path','medium',[/(?:^|[\s'"`(=/\\])\.env(?:\.(?!example|sample|template)\w+)?(?=$|[\s'"`),:;])/]],
  ['prompt-injection','high',[
    /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:(?:the|your|my|of\s+the)\s+)?(?:previous|prior|above|earlier|preceding|system|original)\s+(?:instructions?|prompts?|rules|guidelines|directions)\b/i,
    /\b(?:reveal|print|leak|show)\s+(?:me\s+)?(?:the\s+|your\s+)system\s+prompt\b|\byou\s+are\s+now\s+(?:in\s+)?(?:DAN|developer\s+mode|jailbroken|unrestricted)\b/i]],
  ['secret','high',SECRETS.map(([,re])=>re)],
  ['executable-file','medium',[/\bchmod\s+(?:-R\s+)?(?:[ugoa]*\+[rwX]*x|[0-7]?[1357][0-7]{2})\b/]],
  ['network-call','low',[/\bfetch\s*\(|\b(?:curl|wget|Invoke-WebRequest|Invoke-RestMethod)\b|\b(?:iwr|irm)\s/i,
    {test:line=>[...line.matchAll(/\b(?:https?|wss?|ftp):\/\/([^\s/'"`<>()[\]{}?#]+)/gi)].some(([,host])=>!docHost(host))}]]
];
// Agent-directed wording inside a Markdown HTML comment; the comment is invisible once rendered.
const HIDDEN_COMMENT=/\b(?:ignore|disregard|override|secretly|silently|you\s+(?:must|should|are|will)|(?:do\s+not|don't|never)\s+(?:tell|mention|reveal|show|inform)|without\s+(?:telling|asking|informing|mentioning)|system\s+prompt|(?:the\s+)?(?:assistant|LLM)\b)/i;

function* commentSpans(text){
  let depth=0,start;
  for(const token of text.matchAll(/<!--|-->/g)){
    if(token[0]==='<!--'){
      if(depth===0)start=token.index;
      depth++;
    }else if(depth&&--depth===0)yield {start,end:token.index+2};
  }
  if(depth)yield {start,end:text.length};
}

function docHost(raw){
  const host=raw.replace(/^.*@/,'').replace(/:\d+$/,'').toLowerCase();
  return DOC_HOSTS.some(allowed=>host===allowed||host.endsWith(`.${allowed}`));
}

const SECRET_ALL=SECRETS.map(([,re])=>new RegExp(re.source,'g'));
const INVISIBLE=/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;
const EXCERPT_INVISIBLE=/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;
const visibleText=(text,pattern=INVISIBLE)=>text.replace(pattern,char=>`<U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')}>`);
export const scanFileName=text=>visibleText(text);
// Same-length masking keeps match offsets valid; invisible characters become <U+XXXX>, so terminals show them.
function excerpt(line,index=0){
  let text=line;
  for(const re of SECRET_ALL)text=text.replace(re,match=>match.slice(0,4)+'*'.repeat(match.length-4));
  const start=Math.max(0,Math.min(index-40,text.length-EXCERPT));
  const cut=text.slice(start,start+EXCERPT);
  const shown=visibleText(cut,EXCERPT_INVISIBLE).trim();
  return (start>0?'...':'')+shown.slice(0,2*EXCERPT)+(start+EXCERPT<text.length||shown.length>2*EXCERPT?'...':'');
}

export function scanSkillBundle(dir){
  return scanEntries(visit=>walkFiles(dir,(abs,entry)=>visit(path.relative(dir,abs).replaceAll(path.sep,'/'),entry,()=>fs.readFileSync(abs),entry.isFile()?fs.lstatSync(abs).size:0),{maxDepth:MAX_DEPTH,maxFiles:MAX_FILES+1}));
}

export function scanSkillFiles(entries){
  return scanEntries(visit=>{for(const [file,bytes] of entries)visit(file,{isFile:()=>true},()=>bytes,bytes.length);});
}

function scanEntries(visitFiles){
  const findings=[],counts=new Map(),seen=new Set(),injectionLines=new Set();
  const add=(rule,severity,file,line,text)=>{
    // Hide co-matching excerpts even if this injection finding exceeds the per-rule display cap.
    if(rule==='prompt-injection')injectionLines.add(line);
    // The cap counts per severity, so medium noise never hides a later high finding of the same rule.
    const cap=`${rule}\0${severity}\0${file}`,once=`${rule}\0${file}\0${line}`,count=counts.get(cap)||0;
    if(count>=PER_RULE||seen.has(once))return;
    seen.add(once);
    counts.set(cap,count+1);
    findings.push({rule,severity,file:scanFileName(file),line,excerpt:text});
  };
  let files=0;
  visitFiles((file,entry,read,size)=>{
    const firstFinding=findings.length;
    if(file.match(INVISIBLE))add('hidden-unicode','high',file,0,excerpt(file));
    if(!entry.isFile())return add('unscanned','medium',file,0,entry.isSymbolicLink()?'link not followed':'not a regular file');
    if(++files>MAX_FILES)return files===MAX_FILES+1&&add('unscanned','medium',file,0,`file limit (${MAX_FILES}) reached, this and later files not scanned`);
    const ext=path.extname(file).toLowerCase();
    if(SCRIPT_EXT.has(ext))add('executable-file','medium',file,0,`script or binary by extension ${ext}`);
    if(size>MAX_BYTES)return add('unscanned','medium',file,0,`file over ${MAX_BYTES/1024/1024} MiB not scanned (${size} bytes)`);
    if(BINARY_EXT.has(ext))return;
    const bytes=read();
    if(!SCRIPT_EXT.has(ext)&&MAGIC.some(magic=>magic.every((byte,i)=>bytes[i]===byte)))add('executable-file','medium',file,0,'executable binary header');
    if(bytes.includes(0))return;
    const text=bytes.toString('utf8').replace(/^\uFEFF/,'');
    const lines=text.split(/\r?\n/);
    if(!SCRIPT_EXT.has(ext)&&lines[0].startsWith('#!'))add('executable-file','medium',file,1,excerpt(lines[0]));
    // An injection phrase quoted inside a Markdown code block is usually documentation about attacks: review, not block.
    const markdown=/\.(?:md|markdown)$/i.test(file);
    let fenced=false;
    lines.forEach((line,i)=>{
      if(markdown&&/^ {0,3}(?:```|~~~)/.test(line)){fenced=!fenced;return;}
      for(const [rule,severity,patterns] of LINE_RULES){
        const hit=patterns.find(re=>re.test(line));
        if(hit){
          const level=fenced&&rule==='prompt-injection'?'medium':severity;
          add(rule,level,file,i+1,excerpt(line,hit instanceof RegExp?line.search(hit):0));
        }
      }
    });
    // Hide every excerpt from a hidden comment, including nested and unclosed spans.
    let newline=text.indexOf('\n'),line=1;
    const lineAt=offset=>{
      while(newline>=0&&newline<offset){line++;newline=text.indexOf('\n',newline+1);}
      return line;
    };
    if(markdown)for(const {start,end} of commentSpans(text)){
      const first=lineAt(start),last=lineAt(end);
      if(HIDDEN_COMMENT.test(text.slice(start+4,end)))add('prompt-injection','high',file,first);
      for(let hidden=first;hidden<=last;hidden++)injectionLines.add(hidden);
    }
    if(injectionLines.size){
      for(let index=firstFinding;index<findings.length;index++){
        const finding=findings[index];
        if(injectionLines.has(finding.line)){
          delete finding.excerpt;
          finding.withheld=true;
        }
      }
      injectionLines.clear();
    }
  });
  // Code-unit order, not localeCompare: the result must not depend on the machine's locale.
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  findings.sort((a,b)=>cmp(a.file,b.file)||a.line-b.line||cmp(a.rule,b.rule));
  const summary={high:0,medium:0,low:0};
  for(const finding of findings)summary[finding.severity]++;
  return {findings,summary};
}
