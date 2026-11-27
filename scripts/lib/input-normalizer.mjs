// E2E-GAP: input normalization for ingest-from (npx-command | GitHub URL | owner/repo | path | zip).
import fs from 'node:fs';

const NPX_RE = /^npx\s+(?:-y\s+)?(?:skills(?:@[\w.-]+)?|@[\w/-]+\/skills)\s+add\s+(\S+)(.*)$/i;
const GH_URL_RE = /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+?)(?:\/tree\/([^/\s]+)(?:\/(.*))?)?\/?$/i;

export function sanitizeOriginUrl(value,{allowLocalPath=false}={}){
  if(typeof value!=='string')return value;
  const trimmed=value.trim();
  const http=/^https?:/i.test(trimmed);
  const parsed=trimmed.startsWith('//')?URL.parse('https:'+trimmed):URL.parse(trimmed);
  if(/\p{Cc}/u.test(trimmed)||((http||/^[a-z][\w+.-]*:\/\//i.test(trimmed))&&!parsed)){
    throw Object.assign(new Error('Source URL is invalid'),{
      code:'url-other',hint:'Use a valid HTTPS source URL without control characters'
    });
  }
  const clean=http?trimmed.split(/[?#]/,1)[0].trimEnd():trimmed;
  const hasCredentials=parsed?.username||parsed?.password;
  const hasDelimiters=/[?#]/.test(clean);
  const localPath=hasDelimiters&&allowLocalPath&&(!parsed||/^[a-z]:[/\\]/i.test(clean))&&fs.existsSync(clean);
  if(hasCredentials||(hasDelimiters&&!localPath)){
    throw Object.assign(new Error(hasCredentials?'Source URL contains credentials':'Source URL contains a query or fragment'),{
      code:'url-credentials',hint:hasCredentials?'remove credentials; use a credential helper':'Remove the query and fragment from the source URL'
    });
  }
  return clean;
}

export function normalizeInput(raw){
  const input=String(raw||'').trim().replace(/^["']|["']$/g,'').trim();
  const npx=input.match(NPX_RE);
  if (npx) {
    const ref = sanitizeOriginUrl(npx[1],{allowLocalPath:true});
    const src = input.replace(npx[1],()=>ref);
    const flags = npx[2].trim().split(/\s+/).filter(Boolean);
    let selectedSkill = null;
    for (let i = 0; i < flags.length; i++) {
      const flag = flags[i];
      if (flag === '--skill' || flag === '-s') {
        selectedSkill = flags[++i];
        if (!selectedSkill || selectedSkill.startsWith('-')) return {kind:'invalid',error:'--skill needs a skill name',original:src};
      } else if (flag.startsWith('--skill=')) {
        selectedSkill = flag.slice(8);
        if (!selectedSkill) return {kind:'invalid',error:'--skill needs a skill name',original:src};
      } else if (['--json','--yes','-y','--global','-g','--copy'].includes(flag)) {
        // These affect installation or output, not the governed staging step.
      } else if (flag === '--agent' || flag === '-a') {
        if (!flags[++i] || flags[i].startsWith('-')) return {kind:'invalid',error:'--agent needs an agent name',original:src};
        while (flags[i+1] && !flags[i+1].startsWith('-')) i++;
      } else {
        return {kind:'invalid',error:`unsupported npx flag: ${flag}`,original:src};
      }
    }
    const inner = normalizeInput(ref);
    if(inner.selectedSkill&&selectedSkill&&inner.selectedSkill!==selectedSkill)return {kind:'invalid',error:`Source Skill "${inner.selectedSkill}" conflicts with --skill "${selectedSkill}"; choose the same Skill in both places`,original:src};
    if (inner.kind === 'github' || inner.kind === 'path' || inner.kind === 'zip') return { ...inner, selectedSkill:selectedSkill??inner.selectedSkill, via: 'npx-command', original:src };
    return { kind: 'npx-ref', ref, via: 'npx-command', original:src };
  }

  const src=sanitizeOriginUrl(input,{allowLocalPath:true});
  if(!src)return {kind:'empty',error:'no input'};

  const catalog = src.match(/^https?:\/\/(?:www\.)?skills\.sh\/([^/\s]+)\/([^/\s]+)\/([^/?#\s]+)\/?$/i);
  if (catalog) {
    const [,owner,repo,selectedSkill] = catalog;
    return {kind:'github',owner,repo,url:`https://github.com/${owner}/${repo}`,branch:null,subPath:null,selectedSkill,via:'skills.sh',original:src};
  }

  const gh = src.match(GH_URL_RE);
  if (gh) {
    const [, owner, repoRaw, branch, subPath] = gh;
    const repo = repoRaw.replace(/\.git$/i, '');
    return {
      kind: 'github',
      owner,
      repo,
      url: `https://github.com/${owner}/${repo}`,
      branch: branch || null,
      subPath: subPath || null,
      original: src
    };
  }

  if (/^https?:\/\//i.test(src)) return { kind: 'url-other', error: 'unsupported URL (skills.sh detail links require /owner/repo/skill)', original: src };

  if (/^[\w-]+\/[\w.-]+(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/.test(src) && !src.includes('\\') && !fs.existsSync(src) && !src.split('/').some(part=>part==='.'||part==='..')) {
    const [owner, repoRaw,selectedSkill] = src.split('/');
    const repo = repoRaw.replace(/\.git$/i, '');
    return { kind: 'github', owner, repo, url: `https://github.com/${owner}/${repo}`, branch: null, subPath: null,...(selectedSkill?{selectedSkill}:{}), original: src };
  }

  if (fs.existsSync(src)) {
    const st = fs.statSync(src);
    if (st.isFile() && /\.(zip|skill)$/i.test(src)) return { kind: 'zip', path: src, original: src };
    if (st.isDirectory()) return { kind: 'path', path: src, original: src };
    return { kind: 'unsupported-file', error: `unsupported file type: ${src}`, original: src };
  }

  return { kind: 'not-found', error: `input not found and not a recognized pattern: ${src}`, original: src };
}

export function intakeSourceForOutput(value){
  try{return normalizeInput(value).original;}
  catch{return undefined;}
}
