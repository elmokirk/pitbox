import path from 'node:path';
import YAML from 'yaml';
import {readBoundedFile} from './hashing.mjs';

export function parseFrontmatterLoose(text){
  const t=String(text).replace(/^\uFEFF/,'').replaceAll('\r\n','\n');
  if(!t.startsWith('---\n'))return {};
  const end=t.indexOf('\n---\n',4);
  if(end<0)return {};
  try{return YAML.parse(t.slice(4,end))||{};}catch{return {};}
}

export function extractSkillName(dir){
  let fm={};
  try{fm=parseFrontmatterLoose(readBoundedFile(path.join(dir,'SKILL.md'),'utf8'));}catch(error){if(error.code==='scan-limit')throw error;}
  const name=typeof fm.name==='string'?fm.name.trim():'';
  if(name)return name;
  return path.basename(dir).toLowerCase().replaceAll(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'unnamed-skill';
}

export function normalizeVersion(v){
  const s=String(v||'').trim();
  let m=/^v?(\d+\.\d+\.\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(s);
  if(m)return m[1];
  m=/^v?(\d+\.\d+)$/.exec(s);
  if(m)return `${m[1]}.0`;
  m=/^v?(\d+)$/.exec(s);
  if(m)return `${m[1]}.0.0`;
  return '0.1.0';
}

export function sanitizeFolder(v){
  return String(v||'').trim().toLowerCase().replaceAll(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,'')||'unnamed-skill';
}

export function parseSemVer(v){
  const m=/^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v||'').trim());
  if(!m)return null;
  return {major:Number(m[1]),minor:Number(m[2]),patch:Number(m[3])};
}

export function compareSemVer(a,b){
  const x=parseSemVer(a),y=parseSemVer(b);
  if(!x&&!y)return String(a).localeCompare(String(b));
  if(!x)return -1;
  if(!y)return 1;
  if(x.major!==y.major)return x.major-y.major;
  if(x.minor!==y.minor)return x.minor-y.minor;
  return x.patch-y.patch;
}

export function bumpSemVer(version,cls){
  const p=parseSemVer(version);
  if(!p)throw new Error(`SemVer-invalid version: ${version}`);
  if(cls==='major')return `${p.major+1}.0.0`;
  if(cls==='minor')return `${p.major}.${p.minor+1}.0`;
  if(cls==='patch')return `${p.major}.${p.minor}.${p.patch+1}`;
  throw new Error(`invalid bump class: ${cls}`);
}

function nameTokens(name){
  return String(name||'').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

export function nearCollision(a,b){
  const ta=nameTokens(a),tb=nameTokens(b);
  if(!ta.length||!tb.length)return false;
  const shared=ta.filter(t=>tb.includes(t)&&t.length>=3);
  const sharedCount=shared.length;
  const pa=ta.slice(0,2).join('-'),pb=tb.slice(0,2).join('-');
  const prefixMatch=pa===pb&&ta.length>=2&&tb.length>=2;
  const family=ta[0]===tb[0]&&(ta.length>1||tb.length>1);
  const setA=new Set(ta),setB=new Set(tb);
  const jaccard=[...setA].filter(t=>setB.has(t)).length/[...new Set([...ta,...tb])].length;
  return Boolean(sharedCount>=1&&(prefixMatch||family||jaccard>=0.3)||sharedCount>=2||jaccard>=0.5);
}