import {describe,it,expect} from 'vitest';
import {rankBM25} from '../scripts/lib/bm25.mjs';
import {searchMatch} from '../scripts/lib/search-rank.mjs';

const topics=['routing','forms','testing','security','animation','storage','deployment','observability','accessibility','migration','ingest','libraries','versioning','privacy','backup','search','styling','documents','permissions','sync'];
const docs=topics.flatMap(topic=>[
  {name:`${topic}-guide`,desc:`${topic} workflow for ${topic} tasks`,labels:[],library:null},
  {name:`${topic}-reference`,desc:`${Array(20).fill(topic).join(' ')} workflow catalog with extensive generic coverage`,labels:[],library:null}
]);
// Frozen pre-BM25 TF/IDF baseline, kept only for the ranking comparison.
function previousWinner(query){
  const terms=[...new Set(query.split(/[^a-z0-9]+/).filter(Boolean))];
  const tokens=docs.map(doc=>`${doc.name} ${doc.desc}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  return docs.map((doc,index)=>{
    const match=searchMatch(query,doc.name,doc.desc);
    const score=terms.reduce((sum,term)=>sum+tokens[index].filter(token=>token===term).length*Math.log(1+docs.length/tokens.filter(words=>words.includes(term)).length),0);
    return {name:doc.name,score:match?score+match+1.5:0};
  }).sort((a,b)=>b.score-a.score)[0].name;
}

describe('frozen search-ranking questions',()=>{
  it.each(topics)('ranks concise task-specific %s ahead of keyword stuffing',topic=>{
    expect(rankBM25(docs,`${topic} workflow`,3)[0].name).toBe(`${topic}-guide`);
  });
  it('preserves exact-name and label recall',()=>{
    const corpus=[...docs,{name:'my-task',desc:'Run a task',labels:['daily-driver'],library:null}];
    expect(rankBM25(corpus,'my-task',3)[0].name).toBe('my-task');
    expect(rankBM25(corpus,'daily-driver',3).map(row=>row.name)).toContain('my-task');
  });
  it('matches non-ASCII description and label words without stripping their letters',()=>{
    const corpus=[{name:'your-skill',desc:'Barrierefreiheit prüfen',labels:['öffentlich'],library:null}];
    expect(rankBM25(corpus,'Barrierefreiheit',1)[0].name).toBe('your-skill');
    expect(rankBM25(corpus,'öffentlich',1)[0].name).toBe('your-skill');
  });
  it('improves the frozen 20-question top-1 matrix over the prior keyword-stuffed baseline',()=>{
    const old=topics.filter(topic=>previousWinner(`${topic} workflow`)===`${topic}-guide`).length;
    const improved=topics.filter(topic=>rankBM25(docs,`${topic} workflow`,1)[0].name===`${topic}-guide`).length;
    expect(improved).toBe(20);
    expect(improved).toBeGreaterThan(old);
  });
});
