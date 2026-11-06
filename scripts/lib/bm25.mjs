import {searchMatch,words} from './search-rank.mjs';

export function rankBM25(docs,query,k=5){
  const terms=[...new Set(words(query))];
  if(!terms.length)return [];
  const prepared=docs.map(doc=>{
    const tokens=words(`${doc.name} ${doc.desc} ${doc.library||''} ${(doc.labels||[]).join(' ')}`);
    const tf=new Map();
    for(const token of tokens)tf.set(token,(tf.get(token)||0)+1);
    return {doc,tokens,tf};
  });
  const average=prepared.reduce((sum,entry)=>sum+entry.tokens.length,0)/Math.max(prepared.length,1);
  const df=new Map(terms.map(term=>[term,prepared.filter(entry=>entry.tf.has(term)).length]));
  return prepared.map(({doc,tokens,tf})=>{
    const match=searchMatch(query,doc.name,doc.desc,`${doc.library||''} ${(doc.labels||[]).join(' ')}`);
    if(!match)return {...doc,score:0};
    const norm=1.2*(0.25+0.75*tokens.length/Math.max(average,1));
    const relevance=terms.reduce((score,term)=>{
      const frequency=Math.min(tf.get(term)||0,3); // cap stuffing; keep field length meaningful
      const idf=Math.log(1+(prepared.length-(df.get(term)||0)+0.5)/((df.get(term)||0)+0.5));
      return score+idf*frequency*2.2/(frequency+norm);
    },0);
    const labelHit=(doc.labels||[]).some(label=>words(label).some(term=>terms.includes(term)));
    return {...doc,score:relevance+(match>=100?match:1)+(labelHit?3:0)};
  }).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,k);
}
