// T-AUDIT: trigger-conflict + pollution analysis (pure functions).
// Suggestions follow the json-envelope structured-data contract.
import fs from 'node:fs';
import path from 'node:path';
import { parseFrontmatterLoose } from './naming.mjs';

const STOPWORDS = new Set([
  'the','a','an','when','user','wants','want','use','used','using','to','for','of','in','or','and','with','this','that','including','include','includes','also','is','are','be','your','you','it','its','from','by','on','at','as','if','into','about','than','then','there','their','they','these','those','not','no','can','could','should','would','will','may','might','must','have','has','had','do','does','did','how','what','which','who','whom','whose','where','why','while','before','after','during','between','any','all','some','such','only','own','same','so','too','very','just','more','most','other','over','under','again','further','once','here','both','each','few','nor',
  'der','die','das','und','oder','für','mit','wenn','auch','auf','ein','eine','einen','dem','den','des','ist','sind','werden','wird','kann','können','soll','sollte','von','vom','zu','zum','zur','im','am','als','wie','was','welche','man','nicht','kein','keine','immer','aber','dann','noch','schon'
]);

const PUNCT = /[`~!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?·—–…«»„“”]/g;

export function extractTriggerTokens(description){
  const raw = String(description || '').toLowerCase().replace(PUNCT, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const counts = new Map();
  for (const w of raw.split(' ')) {
    if (!w || w.length < 2 || STOPWORDS.has(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return [...counts.entries()].map(([token, tf]) => ({ token, tf }));
}

function corpusStats(allSkills){
  const N = allSkills.length;
  const df = new Map();
  for (const s of allSkills) {
    for (const { token } of extractTriggerTokens(s.description)) {
      df.set(token, (df.get(token) || 0) + 1);
    }
  }
  const idf = t => Math.log(1 + N / (df.get(t) || 1));
  return { N, df, idf };
}

function avg(arr){ return arr.reduce((a, b) => a + b, 0) / Math.max(arr.length, 1); }

export function bm25Overlap(allSkills, { top = 50, minScore = 0.1 } = {}, stats = corpusStats(allSkills)){
  // inverted index (token -> skill indices): only pairs sharing >=1 token get scored,
  // instead of the old O(n^2) all-pairs scan. Identical results (same idf/tf math).
  const { idf } = stats;
  const tokenized = allSkills.map(s => ({ skill: s, tokens: new Map(extractTriggerTokens(s.description).map(x => [x.token, x.tf])) }));
  const index = new Map();
  tokenized.forEach((entry, i) => {
    for (const t of entry.tokens.keys()) {
      if (!index.has(t)) index.set(t, []);
      index.get(t).push(i);
    }
  });
  const pairSeen = new Map();
  for (const indices of index.values()) {
    if (indices.length < 2) continue;
    for (let a = 0; a < indices.length; a++) {
      for (let b = a + 1; b < indices.length; b++) {
        const i = indices[a], j = indices[b];
        const key = i < j ? i + '-' + j : j + '-' + i;
        pairSeen.set(key, true);
      }
    }
  }
  const pairs = [];
  for (const key of pairSeen.keys()) {
    const dash = key.indexOf('-');
    const i = Number(key.slice(0, dash)), j = Number(key.slice(dash + 1));
    const A = tokenized[i], B = tokenized[j];
    let score = 0;
    const shared = [];
    for (const [t, tfA] of A.tokens) {
      const tfB = B.tokens.get(t);
      if (tfB === undefined) continue;
      const w = idf(t) ** 2 * Math.min(tfA, tfB);
      score += w;
      shared.push({ token: t, score: w });
    }
    const lenA = String(A.skill.description || '').length || 1;
    const lenB = String(B.skill.description || '').length || 1;
    score = score / Math.min(lenA, lenB);
    if (score >= minScore) {
      shared.sort((a, b) => b.score - a.score);
      pairs.push({ a: A.skill.name, b: B.skill.name, score, sharedTokens: shared.slice(0, 5).map(x => x.token) });
    }
  }
  pairs.sort((x, y) => y.score - x.score);
  return pairs.slice(0, top);
}

export function pollutionScore(skill, allSkills, stats){
  const desc = String(skill.description || '');
  const tokens = extractTriggerTokens(desc);
  const { idf, N } = stats || corpusStats(allSkills);
  const lengths = allSkills.map(s => String(s.description || '').length);
  const mu = (stats && stats._mu !== undefined) ? stats._mu : avg(lengths);
  const sigma = (stats && stats._sigma !== undefined) ? stats._sigma : (Math.sqrt(avg(lengths.map(l => (l - mu) ** 2))) || 1);
  const lenZ = (desc.length - mu) / sigma;
  let low = 0;
  const maxIdf = Math.log(1 + N);
  for (const { token } of tokens) {
    if (idf(token) < maxIdf * 0.3) low++;
  }
  const lowIdfShare = tokens.length ? low / tokens.length : 0;
  const wordCount = desc.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).length;
  const uniqueTokenRatio = tokens.length / Math.max(wordCount, 1);
  const bloatScore = Math.max(0, lenZ) + tokens.length / 100 + lowIdfShare * 2;
  return { descriptionLength: desc.length, tokenCount: tokens.length, uniqueTokenRatio, bloatScore };
}

export function findabilityScore(skill, allSkills, stats){
  const { idf, N } = stats || corpusStats(allSkills);
  const tokens = extractTriggerTokens(skill.description);
  if (!tokens.length) return 0;
  const maxIdf = Math.log(1 + N);
  let distinct = 0;
  for (const { token } of tokens) {
    if (idf(token) >= maxIdf * 0.6) distinct++;
  }
  const distinctShare = distinct / tokens.length;
  const desc = String(skill.description || '');
  const lenPenalty = desc.length > 1200 ? 0.25 : desc.length > 800 ? 0.1 : 0;
  return Math.round(Math.max(0, Math.min(100, distinctShare * 100 * (1 - lenPenalty))));
}

export function auditTriggers(allSkills, { top = 50, minScore = 0.1 } = {}){
  // corpus stats computed ONCE and threaded through (was: 3-4 full recomputes + 1000x length-map).
  const stats = corpusStats(allSkills);
  const lengths = allSkills.map(s => String(s.description || '').length);
  stats._mu = avg(lengths);
  stats._sigma = Math.sqrt(avg(lengths.map(l => (l - stats._mu) ** 2))) || 1;
  const conflicts = bm25Overlap(allSkills, { top, minScore }, stats);
  const polluted = allSkills
    .map(s => ({ skill: s.name, ...pollutionScore(s, allSkills, stats) }))
    .sort((a, b) => b.bloatScore - a.bloatScore)
    .slice(0, 25);
  const findability = allSkills
    .map(s => ({ skill: s.name, score: findabilityScore(s, allSkills, stats) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, 25);
  const { idf } = corpusStats(allSkills);
  const conflictBySkill = new Map();
  for (const c of conflicts) {
    for (const name of [c.a, c.b]) {
      if (!conflictBySkill.has(name)) conflictBySkill.set(name, []);
      conflictBySkill.get(name).push(c);
    }
  }
  const suggestions = [];
  for (const [name, cs] of conflictBySkill) {
    const s = allSkills.find(x => x.name === name);
    if (!s) continue;
    const trimTokens = new Map();
    for (const c of cs) {
      for (const t of c.sharedTokens) {
        trimTokens.set(t, (trimTokens.get(t) || 0) + idf(t));
      }
    }
    suggestions.push({
      type: 'description-rewrite',
      target: name,
      payload: {
        currentLength: String(s.description || '').length,
        topConflicts: cs.slice(0, 3).map(c => ({ with: c.a === name ? c.b : c.a, score: c.score })),
        suggestedTrimTokens: [...trimTokens.entries()].sort((a, b) => a[1] - b[1]).slice(0, 5).map(x => x[0])
      }
    });
  }
  return { conflicts, polluted, findability, suggestions };
}

export function recordsToAuditInput(records){
  const out = [];
  for (const r of records) {
    if (!r || !r.manifest?.name || !r.dir) continue;
    let description = '';
    try {
      const md = fs.readFileSync(path.join(r.dir, 'SKILL.md'), 'utf8');
      const fm = parseFrontmatterLoose(md);
      description = fm.description || '';
    } catch {}
    out.push({ name: r.manifest.name, description, library: r.manifest.library || null, category: r.manifest.category || null });
  }
  return out;
}