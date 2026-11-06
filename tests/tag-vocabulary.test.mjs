import {describe,it,expect} from 'vitest';
import {normalizeLabels,tagVocabulary,validateLabels} from '../scripts/lib/labels.mjs';

describe('workspace tag vocabulary',()=>{
  it('normalizes Unicode and keeps the first workspace spelling, counting each Skill once',()=>{
    const rows=[{labels:['Design','design','cafe\u0301']},{labels:['DESIGN','Café','review']}];
    expect(tagVocabulary(rows)).toEqual([{label:'café',count:2},{label:'Design',count:2},{label:'review',count:1}]);
    expect(normalizeLabels([' design ','DESIGN','Cafe\u0301','new'],tagVocabulary(rows))).toEqual(['Design','café','new']);
  });
  it('shares the CLI validation limits without limiting the workspace vocabulary',()=>{
    expect(()=>validateLabels(['-bad'])).toThrow('Invalid tag');
    expect(()=>validateLabels(['x'.repeat(41)])).toThrow('Invalid tag');
    expect(()=>validateLabels(Array.from({length:21},(_,i)=>`tag-${i}`))).toThrow('at most 20');
    expect(validateLabels(['cafe\u0301','CAFÉ'])).toEqual(['café']);
  });
});
