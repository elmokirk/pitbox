import {bundleRelativePath} from './skill-files.mjs';
import {parseSkill,validateSkillDescription} from './workspace.mjs';

// One trust boundary for queuing a draft and applying its files after owner review.
export function proposalPaths(files){
  const seen=new Set();
  return files.map(file=>{
    const parts=String(file.path).split('/');
    if(parts.some(part=>part!=='.'&&part!=='..'&&(/[<>:"|?*\x00-\x1f\x7f]/.test(part)||/[. ]$/.test(part)||/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part))))throw new Error(`invalid file path: ${file.path} (not writable on Windows (reserved name or invalid character))`);
    let rel;
    try{
      rel=bundleRelativePath(file.path);
      if(file.path.length>240||file.path.includes('\\'))throw new Error();
    }catch{throw new Error(`invalid file path: ${file.path} (no traversal/absolute paths)`);}
    const key=rel.toLowerCase();
    for(const other of seen){
      if(key.startsWith(other+'/')||other.startsWith(key+'/'))throw new Error(`invalid file path: ${file.path} (file/ancestor conflict with ${other})`);
    }
    if(seen.has(key)||rel.split('/').some(part=>['skill.yaml','.git','node_modules'].includes(part.toLowerCase())))throw new Error('Duplicate or managed proposal path');
    seen.add(key);
    return rel;
  });
}

// Queue and approval share required frontmatter checks; invalid drafts spend no quota.
export function validateProposal(name,files){
  const paths=proposalPaths(files);
  const md=files[paths.indexOf('SKILL.md')];
  if(!md)throw new Error('Proposal requires SKILL.md');
  let frontmatter;
  try{({frontmatter}=parseSkill(md.content,{file:'Proposal SKILL.md'}));}
  catch(error){throw new Error(error.message.slice(0,400),{cause:error});}
  if(typeof frontmatter.name!=='string'||!frontmatter.name.trim()||frontmatter.name!==name)throw new Error('Proposal SKILL.md name must match the requested Skill');
  validateSkillDescription(frontmatter,'Proposal SKILL.md');
  return paths;
}
