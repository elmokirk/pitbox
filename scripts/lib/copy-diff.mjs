// Copy comparison for drift review: unified hunks and per-file status between two Skill copies.
// Read-only: bounded trees, text reads and unified hunks; serialized comparison stays below 512 KiB.
import fs from 'node:fs';
import path from 'node:path';
import {TextDecoder} from 'node:util';
import {hashFile,hashTree,walkFiles,lfContent} from './hashing.mjs';

export const DIFF_MAX_HUNK_LINES=400;
export const DIFF_OUTPUT_LIMIT=512*1024;
export const DIFF_FILE_LIMIT=512;
const DIFF_TEXT_LIMIT=256*1024;
const DIFF_LINE_LIMIT=2000;
const CONTEXT=3;
// Managed metadata never travels to a harness copy, so it is not compared either.
const MANAGED=/(^|\/)skill\.yaml$|(^|\/)\.gitkeep$|\.pyc$/;

const decoder=new TextDecoder('utf8',{fatal:true});

// Same binary rule as the bundle reader: control bytes (except tab/LF/CR), DEL or invalid UTF-8.
function textOrNull(bytes){
  if(bytes.includes(0))return null;
  if(bytes.some(byte=>byte<32&&![9,10,13].includes(byte)||byte===127))return null;
  try{return decoder.decode(bytes);}catch{return null;}
}

function splitLines(text){
  const lines=text.split(/\r?\n/);
  if(lines[lines.length-1]==='')lines.pop();
  return lines;
}

// Longest-common-subsequence ops over two line arrays; runs of equal lines collapse to '=' ops.
function lcsOps(a,b){
  const start=0,midA=a,midB=b,ops=[];
  const n=midA.length,m=midB.length,width=m+1;
  const dp=new Int32Array((n+1)*width);
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)
    dp[i*width+j]=midA[i]===midB[j]?dp[(i+1)*width+j+1]+1:Math.max(dp[(i+1)*width+j],dp[i*width+j+1]);
  let i=0,j=0;
  while(i<n&&j<m){
    if(midA[i]===midB[j]){ops.push(['=',start+i]);i++;j++;}
    else if(dp[(i+1)*width+j]>=dp[i*width+j+1]){ops.push(['-',start+i]);i++;}
    else{ops.push(['+',start+j]);j++;}
  }
  while(i<n){ops.push(['-',start+i]);i++;}
  while(j<m){ops.push(['+',start+j]);j++;}
  return ops;
}

// Unified hunks from LCS ops: @@ headers, 3 context lines, merged gaps.
export function unifiedHunks(oldText,newText,{maxLines=DIFF_MAX_HUNK_LINES}={}){
  const a=splitLines(oldText),b=splitLines(newText),ops=lcsOps(a,b);
  let oldPos=0,newPos=0;
  const rows=ops.map(([type])=>{
    const row={type,oldPos,newPos,line:type==='+'?b[newPos]:a[oldPos]};
    if(type!=='+')oldPos++;
    if(type!=='-')newPos++;
    return row;
  });
  const lines_added=rows.filter(row=>row.type==='+').length,lines_removed=rows.filter(row=>row.type==='-').length;
  const ranges=[];
  for(let i=0;i<rows.length;i++){
    if(rows[i].type==='=')continue;
    const first=Math.max(0,i-CONTEXT),last=Math.min(rows.length,i+CONTEXT+1),prior=ranges.at(-1);
    if(prior&&first<=prior[1])prior[1]=last;else ranges.push([first,last]);
  }
  const hunks=[];let emitted=0,truncated=false;
  for(const [first,last] of ranges){
    const block=rows.slice(first,last),oldCount=block.filter(row=>row.type!=='+').length,newCount=block.filter(row=>row.type!=='-').length;
    const header=`@@ -${oldCount?block[0].oldPos+1:block[0].oldPos},${oldCount} +${newCount?block[0].newPos+1:block[0].newPos},${newCount} @@`;
    const lines=[header,...block.map(row=>`${row.type==='='?' ':row.type}${row.line}`)];
    const remaining=maxLines-emitted;
    if(remaining<2){truncated=true;break;}
    hunks.push(lines.slice(0,remaining).join('\n'));emitted+=Math.min(remaining,lines.length);
    if(lines.length>remaining){truncated=true;break;}
  }
  return {hunks,lines_added,lines_removed,truncated};
}

export function assertUnlinkedPath(target){
  let current=path.resolve(target);
  while(true){
    if(fs.existsSync(current)){const stat=fs.lstatSync(current);if(stat.isSymbolicLink()||stat.isFile()&&stat.nlink!==1)throw new Error('Links and junctions are blocked');}
    const parent=path.dirname(current);if(parent===current)break;current=parent;
  }
}

// One side of a comparison: a directory tree, or in-memory proposal entries.
export function directorySide(dir){
  assertUnlinkedPath(dir);
  const files=new Map();
  let truncated=false,visited=0;
  try{
    walkFiles(dir,(file,entry)=>{
      if(entry.isSymbolicLink())throw new Error('Links and junctions are blocked');
      if(!entry.isFile())return;
      const rel=path.relative(dir,file).replaceAll(path.sep,'/');
      if(MANAGED.test(rel))return;
      const stat=fs.lstatSync(file);
      if(stat.nlink!==1)throw new Error('Hard-linked files are blocked');
      files.set(rel,{abs:file,size:stat.size,mtimeMs:stat.mtimeMs});
    },{skip:entry=>{if(++visited>4096)throw Object.assign(new Error('Tree enumeration limit reached'),{code:'scan-limit'});return ['node_modules','.git','__pycache__'].includes(entry.name);},maxFiles:DIFF_FILE_LIMIT,maxDepth:8});
  }catch(error){
    if(error.code!=='scan-limit')throw error;
    truncated=true;
    // Return only the inspected prefix and mark it as incomplete.
  }
  return {files,truncated};
}

export function inMemorySide(entries){
  const files=new Map();
  for(const [rel,bytes] of entries)files.set(rel,{bytes,size:bytes.length,mtimeMs:null});
  return {files,truncated:false};
}

function sideBytes(entry){
  if(entry.bytes)return entry.bytes;
  if(entry.size>DIFF_TEXT_LIMIT)return null;
  return fs.readFileSync(entry.abs);
}

function sameBytes(a,b){
  if(a.size!==b.size)return false;
  if(a.bytes||b.bytes){
    const x=a.bytes??fs.readFileSync(a.abs);
    const y=b.bytes??fs.readFileSync(b.abs);
    return x.equals(y);
  }
  return hashFile(a.abs)===hashFile(b.abs);
}

// Reuse the canonical bounded CRLF hash for files too large for a text preview.
const normalizedFileHash=entry=>hashTree(path.dirname(entry.abs),{content:lfContent,include:(_,file)=>file===entry.abs,skip:entry=>entry.isDirectory()});

// Compare two sides; a is the workspace copy, b the other copy. Both sides are read-only.
export function compareSides(a,b,{outputLimit=DIFF_OUTPUT_LIMIT,maxHunkLines=DIFF_MAX_HUNK_LINES,summaryOnly=false}={}){
  const names=[...new Set([...a.files.keys(),...b.files.keys()])].sort();
  const files=[];
  let budget=Math.max(0,outputLimit-128*1024);
  let newerA=null,newerB=null;
  let added=0,removed=0,changed=0,same=0,totalChangedLines=0;
  for(const rel of names){
    const fa=a.files.get(rel),fb=b.files.get(rel);
    const mtimeA=fa?.mtimeMs!=null?new Date(fa.mtimeMs).toISOString():null;
    const mtimeB=fb?.mtimeMs!=null?new Date(fb.mtimeMs).toISOString():null;
    if(fa&&fa.mtimeMs!==null&&(newerA===null||fa.mtimeMs>newerA))newerA=fa.mtimeMs;
    if(fb&&fb.mtimeMs!==null&&(newerB===null||fb.mtimeMs>newerB))newerB=fb.mtimeMs;
    const entry={path:rel,mtime_workspace:mtimeA,mtime_compared:mtimeB};
    const bytesA=fa?sideBytes(fa):Buffer.alloc(0),bytesB=fb?sideBytes(fb):Buffer.alloc(0);
    const textA=bytesA===null?null:textOrNull(bytesA),textB=bytesB===null?null:textOrNull(bytesB);
    const lineEndingsOnly=!!fa&&!!fb&&(
      textA!==null&&textB!==null&&textA!==textB&&lfContent(rel,bytesA).equals(lfContent(rel,bytesB))
      ||(bytesA===null||bytesB===null)&&!sameBytes(fa,fb)&&normalizedFileHash(fa)===normalizedFileHash(fb));
    if(lineEndingsOnly)entry.line_endings_differ=true;
    const equal=!!fa&&!!fb&&(lineEndingsOnly||sameBytes(fa,fb));
    if(!equal){
      entry.status=!fa?'added':!fb?'removed':'changed';
      if(!fa)added++;else if(!fb)removed++;else changed++;
      if(textA===null||textB===null){
        entry.binary=true;
        entry.lines_added=null;entry.lines_removed=null;
        entry.note=((fa?.size||0)>DIFF_TEXT_LIMIT||(fb?.size||0)>DIFF_TEXT_LIMIT)?'file over 256 KiB; listed without hunks':'binary file; listed without hunks';
      }else if(summaryOnly){
        const left=splitLines(textA),right=splitLines(textB);
        let prefix=0,suffix=0;
        while(prefix<left.length&&prefix<right.length&&left[prefix]===right[prefix])prefix++;
        while(suffix<left.length-prefix&&suffix<right.length-prefix&&left[left.length-1-suffix]===right[right.length-1-suffix])suffix++;
        entry.lines_added=right.length-prefix-suffix;
        entry.lines_removed=left.length-prefix-suffix;
        totalChangedLines+=entry.lines_added+entry.lines_removed;
      }else if(splitLines(textA).length>DIFF_LINE_LIMIT||splitLines(textB).length>DIFF_LINE_LIMIT){
        entry.lines_added=null;entry.lines_removed=null;
        entry.note='over 2000 lines on one side; listed without hunks';
      }else{
        const diff=unifiedHunks(textA,textB,{maxLines:maxHunkLines});
        entry.lines_added=diff.lines_added;
        entry.lines_removed=diff.lines_removed;
        totalChangedLines+=diff.lines_added+diff.lines_removed;
        const hunkBytes=diff.hunks.reduce((sum,hunk)=>sum+Buffer.byteLength(JSON.stringify(hunk))+1,0);
        if(hunkBytes>budget){entry.note='output limit reached; hunks omitted';}
        else{entry.hunks=diff.hunks;entry.hunks_truncated=diff.truncated;budget-=hunkBytes;}
      }
    }else{
      entry.status='same';
      entry.lines_added=0;entry.lines_removed=0;
      same++;
    }
    files.push(entry);
  }
  const newer=newerA===null&&newerB===null?null:newerA===null?'compared':newerB===null?'workspace':newerA===newerB?null:newerA>newerB?'workspace':'compared';
  const result={
    files,
    counts:{added,removed,changed,same},
    total_changed_lines:totalChangedLines,
    newer,
    truncated:a.truncated||b.truncated||names.length>DIFF_FILE_LIMIT,
    hunks_omitted:files.some(file=>file.note==='output limit reached; hunks omitted')
  };
  while(Buffer.byteLength(JSON.stringify(result))>outputLimit-8192&&files.length){
    files.pop();result.truncated=true;
  }
  return result;
}