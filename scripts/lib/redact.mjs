import os from 'node:os';

const ABSOLUTE_PATH=/(?:file:[/\\]|[a-z]:[/\\]|\\\\[^\\\s]+\\|(?:^|(?<=[\s"'\x60=:[(<,{;]))(?:~[/\\]|[/\\](?=[^\s])))/i;
const SLASH_UNC=/\/\/[^/\\\s]+\/(?=[^/\\\s])/i;
const RELATIVE_URL=/(?<![\w:/])\/\/[^\s"'\x60<>]+/gi;
const WEB_AUTHORITY=/^\/\/[a-z\d-]+(?:\.[a-z\d-]+)+(?=[:/\s?#]|$)/i;
const NETWORK_SHARE=/^\/\/[a-z\d.-]+[/\\][^/\\?#]+\$(?=[/\\?#]|$)/i;
const NESTED_URL=/(?<![a-z\d+.-])[a-z][a-z\d+.-]*:\/\/|(?<=[\s?&#=("'\x60])\/\/(?=[^/])/gi;
const INPUT_URL=/(?<![a-z\d+.-])[a-z][a-z\d+.-]*:\/\/[^\s"'\x60<>]+/gi;
const CREDENTIAL_NAMES='(?:[\\w-]+[_-]token|(?:access|refresh|auth|id|session|csrf|private|personalAccess)token|token|api[_-]?key|(?:client[_-]?)?secret|password|passwd|passphrase|(?:proxy[_-]?)?authorization|bearer|(?:set[_-]?)?cookie|credentials?)';
// A credential name starts a word: not inside a longer name, and not as the last segment of a path (a folder named
// secret in "skills/x/secret: missing ..." is no assignment).
const NOT_AFTER_NAME_OR_PATH='(?<![\\w/\\\\-])';
const CREDENTIAL_FIELD=new RegExp('^'+CREDENTIAL_NAMES+'$','i');
const URL_SECRET=new RegExp('[?&#]\\s*(?:'+CREDENTIAL_NAMES+'|signature|sig)\\s*=\\s*','gi');
const QUOTED_VALUE=/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60/s.source;
const ESCAPED_ASSIGNMENT=new RegExp(NOT_AFTER_NAME_OR_PATH+CREDENTIAL_NAMES+String.raw`(?:\\*["'\x60])?\s*[:=]\s*(\\+(?:["'\x60]|u00(?:22|27|60)|x(?:22|27|60)))([\s\S]*?)(?:(?<!\\)\1|$)`,'dgi');
const ASSIGNMENT=new RegExp(NOT_AFTER_NAME_OR_PATH+CREDENTIAL_NAMES+String.raw`["'\x60]?\s*[:=]\s*(`+QUOTED_VALUE+String.raw`|\[token redacted\]|(?:(?:bearer|basic)\s+)?[^\s"'\x60<>,;}]+)`,'dgi');
const CREDENTIAL_VALUE=/(?<=\bbearer\s+)[^\s"'\x60<>,;]+|\b(?:gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,})\b/gi;
const COOKIE_HEADER=/(?<![\w-])(?:set-)?cookie[ \t]*:[ \t]*(?![ \t"'\x60])([^\r\n]+)/dgi;
const PERCENT_CHARACTER=/%(?:f[0-4](?:%[89ab][\da-f]){3}|e[\da-f](?:%[89ab][\da-f]){2}|c[2-9a-f]%[89ab][\da-f]|d[\da-f]%[89ab][\da-f]|[\da-f]{2})/gi;
const INPUT_WORD=/[\p{L}\p{N}\p{M}_-]/u;

function urlCredentialRange(url,start,originalIndex){
  const authorityStart=url.startsWith('//')?2:url.indexOf('://')+3;
  const width=index=>originalIndex(start+index+1)-originalIndex(start+index);
  const delimiterWidth=Math.max(width(authorityStart-2),width(authorityStart-1));
  let authorityEnd=authorityStart;
  while(authorityEnd<url.length){
    if(/[/\\?#]/.test(url[authorityEnd])&&width(authorityEnd)<=delimiterWidth)break;
    authorityEnd++;
  }
  const at=url.lastIndexOf('@',authorityEnd-1);
  return at>=authorityStart?{start:start+authorityStart,end:start+at,label:'[credential redacted]'}:null;
}

function urlHasLocalPath(url,start,value,originalIndex){
  const schemeEnd=url.startsWith('//')?2:url.indexOf('://')+3;
  const tailStart=url.slice(schemeEnd).search(/[/\\?#]/);
  if(tailStart<0)return false;
  const offset=schemeEnd+tailStart;
  const [pathname,...components]=url.slice(offset).split(/[?&#]/);
  const originalOffset=originalIndex(start+offset);
  const hasLiteralSlash=value[originalOffset]==='/'||value.startsWith('\\/',originalOffset);
  const path=pathname.startsWith('/')&&hasLiteralSlash?pathname.slice(1):pathname;
  if(ABSOLUTE_PATH.test(path)||SLASH_UNC.test(path))return true;
  return components.some(component=>{
    const separator=component.indexOf('=');
    const part=component.slice(separator+1).trimStart();
    return !/^(?!file:)[a-z][a-z\d+.-]*:\/\//i.test(part)&&ABSOLUTE_PATH.test(part);
  });
}

function decodePercent(value){
  let text=value;
  let positions;
  while(/%[a-f0-9]{2}/i.test(text)){
    const previous=positions;
    const previousLength=text.length;
    positions=[];
    let cursor=0;
    text=text.replace(PERCENT_CHARACTER,(encoded,index)=>{
      while(cursor<=index){
        positions.push(previous?.[cursor]??cursor);
        cursor++;
      }
      cursor+=encoded.length-1;
      try {
        const decoded=decodeURIComponent(encoded);
        if(decoded.length===2)positions.push(positions.at(-1));
        return decoded;
      }catch{
        return encoded.replace(/%([a-f0-9]{2})/gi,(_,byte,offset)=>{
          if(offset)positions.push(previous?.[index+offset]??index+offset);
          return String.fromCharCode(Number.parseInt(byte,16));
        });
      }
    });
    while(cursor<=previousLength){
      positions.push(previous?.[cursor]??cursor);
      cursor++;
    }
  }
  return {text,positions};
}

function decodeForScan(value){
  const {text,positions}=decodePercent(value);
  if(!/\\(?:\/|u[\da-f]{4})/i.test(text))return {text,positions};
  const quotedStrings=text.matchAll(/"(?:\\.|[^"\\])*"/gs);
  let quoted=quotedStrings.next().value;
  const escapes=/\\\\|\\\/|\\u[\da-f]{4}/gi;
  const offsets=[];
  let cursor=0;
  const decoded=text.replace(escapes,(escape,index)=>{
    if(escape==='\\\\')return escape;
    if(/^\\u/i.test(escape)&&/(?:^|[^\w])[a-z]:$/i.test(text.slice(Math.max(0,index-3),index)))return escape;
    while(quoted&&quoted.index+quoted[0].length<=index)quoted=quotedStrings.next().value;
    if(escape.toLowerCase()==='\\u0022'&&quoted&&quoted.index<index)return escape;
    while(cursor<=index){
      offsets.push(positions?.[cursor]??cursor);
      cursor++;
    }
    cursor=index+escape.length;
    return escape==='\\/'?'/':String.fromCharCode(Number.parseInt(escape.slice(2),16));
  });
  if(offsets.length===0)return {text,positions};
  while(cursor<=text.length){
    offsets.push(positions?.[cursor]??cursor);
    cursor++;
  }
  return {text:decoded,positions:offsets};
}

function redactText(value,privateRoots,options){
  const {keepDefaultWorkspaceExample,keepLocalPaths,hideUrls,untrusted}=options;
  const {text,positions}=decodeForScan(value);
  const originalIndex=index=>positions?.[index]??index;
  const normalized=text.replaceAll('\\','/').toLowerCase();
  const rootMatches=[];
  const rootLabels=[];
  const urlText=text.replace(/[\s"'\x60<>]/g,(char,index)=>value[originalIndex(index)]===char?char:'_');
  const urls=[...urlText.matchAll(INPUT_URL)];
  for(const relative of urlText.matchAll(RELATIVE_URL)){
    const {0:url,index}=relative;
    if(urls.some(absolute=>absolute.index<=index&&index<absolute.index+absolute[0].length))continue;
    if(NETWORK_SHARE.test(url))continue;
    if(WEB_AUTHORITY.test(url)||urlCredentialRange(url,index,originalIndex))urls.push(relative);
  }
  const localUrls=[];
  let withoutUrls=text;
  for(const {0:url,index} of urls){
    if(/^file:/i.test(url))continue;
    if(!keepLocalPaths&&urlHasLocalPath(text.slice(index,index+url.length),index,value,originalIndex))localUrls.push(index);
    withoutUrls=withoutUrls.slice(0,index)+'x'.repeat(url.length)+withoutUrls.slice(index+url.length);
  }
  for(const {dir,label} of privateRoots){
    let start=normalized.indexOf(dir);
    if(!label){
      if(start>=0)rootMatches.push({start,length:dir.length});
      continue;
    }
    while(start>=0){
      const end=start+dir.length;
      const afterSlash=normalized[end]==='/'?end+1:end;
      rootLabels.push({start,end,label});
      withoutUrls=withoutUrls.slice(0,start)+'x'.repeat(afterSlash-start)+withoutUrls.slice(afterSlash);
      start=normalized.indexOf(dir,end);
    }
  }
  const scanText=keepDefaultWorkspaceExample
    ?withoutUrls.replace(/~\/pitbox(?=$|[\s).,`"'])/g,'x'.repeat('~/pitbox'.length))
    :withoutUrls;
  const match=keepLocalPaths?null:ABSOLUTE_PATH.exec(scanText);
  const unc=keepLocalPaths?null:SLASH_UNC.exec(scanText);
  const pathStart=Math.min(match?.index??Infinity,unc?.index??Infinity,...rootMatches.map(root=>root.start),...localUrls);
  const ranges=[...rootLabels];
  for(const {0:url,index} of urls){
    if(hideUrls)ranges.push({start:index,end:index+url.length,label:'[URL redacted]'});
    const decoded=text.slice(index,index+url.length);
    const credential=urlCredentialRange(url,index,originalIndex);
    if(credential)ranges.push(credential);
    for(const nested of decoded.matchAll(NESTED_URL)){
      if(nested.index===0)continue;
      const offset=nested.index+nested[0].length-2;
      const nestedCredential=urlCredentialRange(url.slice(offset),index+offset,originalIndex);
      if(nestedCredential)ranges.push(nestedCredential);
    }
    for(const secret of decoded.matchAll(URL_SECRET)){
      const start=index+secret.index+secret[0].length;
      let end=start;
      while(end<index+url.length&&!/[&#]/.test(value[originalIndex(end)]))end++;
      ranges.push({start,end,label:'[token redacted]'});
    }
  }
  for(const match of urlText.matchAll(CREDENTIAL_VALUE)){
    if(match[0]!=='[token')ranges.push({start:match.index,end:match.index+match[0].length,label:'[token redacted]'});
  }
  for(const match of text.matchAll(COOKIE_HEADER)){
    const [start,end]=match.indices[1];
    ranges.push({start,end,label:'[token redacted]'});
  }
  const escapedAssignments=[...text.matchAll(ESCAPED_ASSIGNMENT)];
  for(const match of escapedAssignments){
    const [start,end]=match.indices[2];
    ranges.push({start,end,label:'[token redacted]'});
  }
  for(const match of text.matchAll(ASSIGNMENT)){
    if(escapedAssignments.some(escaped=>escaped.index<=match.index&&match.index<escaped.index+escaped[0].length))continue;
    const [start,valueEnd]=match.indices[1];
    let end=valueEnd;
    const quoted=/^["'\x60]/.test(match[1]);
    if(!quoted&&match[1]!=='[token redacted]'){
      while(end<text.length&&!/[\s"'\x60<>,;}]/.test(value[originalIndex(end)]))end++;
    }
    ranges.push({start:start+Number(quoted),end:end-Number(quoted),label:'[token redacted]'});
  }
  for(const needle of untrusted){
    const firstIsWord=needle.length===1||INPUT_WORD.test(needle[0]);
    const lastIsWord=needle.length===1||INPUT_WORD.test(needle.at(-1));
    let start=text.indexOf(needle);
    while(start>=0){
      const end=start+needle.length;
      if((!firstIsWord||!INPUT_WORD.test(text[start-1]||''))&&(!lastIsWord||!INPUT_WORD.test(text[end]||''))){
        ranges.push({start,end,label:'[input redacted]'});
      }
      start=text.indexOf(needle,end);
    }
  }
  let output='',cursor=0;
  for(const range of ranges.sort((a,b)=>a.start-b.start||b.end-a.end)){
    if(range.start>=pathStart||range.start===range.end)continue;
    if(range.start<cursor){cursor=Math.max(cursor,range.end);continue;}
    output+=value.slice(originalIndex(cursor),originalIndex(range.start))+range.label;
    cursor=range.end;
  }
  if(pathStart!==Infinity){
    const before=output+value.slice(originalIndex(cursor),originalIndex(pathStart));
    const rootEnd=Math.max(...rootMatches.filter(root=>root.start===pathStart).map(root=>root.start+root.length));
    // A path in double quotes ends at its closing quote, so the sentence after it stays readable.
    // Only a quote followed by whitespace, punctuation or the end closes it (a Linux path may hold a quote).
    const closing=text[pathStart-1]==='"'?text.slice(pathStart).search(/"(?=[\s.,;:!?)\]]|$)/):-1;
    if(closing>=0)return finishQuoted(pathStart+closing);
    function finishQuoted(end){
      if(end<=pathStart||text.slice(pathStart,end).includes('\n'))return `${before.trimEnd()} [path redacted]`.trimStart();
      return before+'[path redacted]'+redactText(value.slice(originalIndex(end)),privateRoots,options);
    }
    if(Number.isFinite(rootEnd)&&/^[;,)][ \t]/.test(text.slice(rootEnd))){
      return before+'[path redacted]'+redactText(value.slice(originalIndex(rootEnd)),privateRoots,options);
    }
    return `${before.trimEnd()} [path redacted]`.trimStart();
  }
  return output+value.slice(originalIndex(cursor));
}

export function redact(value, {
  root=process.env.PITBOX_ROOT,workspaceLabel='',homeLabel='',keepDefaultWorkspaceExample=false,
  keepLocalPaths=false,hideUrls=false,
  hideUntrusted=/** @type {(field: string) => boolean} */ (()=>true),keepLocator=/** @type {(field: string) => boolean} */ (()=>false),untrusted=/** @type {(string | undefined)[]} */ ([])
}={}){
  const privateRoots=keepLocalPaths?[]:[
    [root,workspaceLabel], [os.homedir(),homeLabel], [process.env.HOME,homeLabel], [process.env.USERPROFILE,homeLabel]
  ].filter(([dir])=>dir).map(([dir,label])=>({dir:dir.replaceAll('\\','/').toLowerCase(),label}));
  const options={keepDefaultWorkspaceExample,keepLocalPaths,hideUrls,untrusted:[...new Set(untrusted.filter(Boolean).map(value=>decodeForScan(value).text))]};
  function visit(item,field=''){
    if(typeof item==='string'){
      const scoped=hideUntrusted(field)?options:{...options,untrusted:[]};
      return keepLocator(field)
        ?redactText(item,[],{...scoped,keepLocalPaths:true}):redactText(item,privateRoots,scoped);
    }
    if(Array.isArray(item))return item.map(entry=>visit(entry,field+'[]'));
    if(item&&typeof item==='object'){
      const used=new Set(Object.keys(item));
      return Object.fromEntries(Object.entries(item).map(([key,entry])=>{
        let safeKey=redactText(key,privateRoots,options);
        if(safeKey!==key){
          const base=safeKey;
          for(let count=2;used.has(safeKey);count++)safeKey=base+' ('+count+')';
          used.add(safeKey);
        }
        const segment=key.replace(/[.[\]]/g,char=>'%'+char.charCodeAt(0).toString(16))||'%00';
        const childField=field?field+'.'+segment:segment;
        return [safeKey,CREDENTIAL_FIELD.test(decodeForScan(key).text.trim())?'[token redacted]':visit(entry,childField)];
      }));
    }
    return item;
  }
  return visit(value);
}
