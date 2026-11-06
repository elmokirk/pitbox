// Shared by the CLI and UI. Vocabulary order defines the first spelling of a tag.
export const labelKey=label=>String(label).trim().normalize('NFC').toLowerCase();
const LABEL_PATTERN=/^[\p{L}\p{N}][\p{L}\p{N} _./-]{0,39}$/u;

export function normalizeLabels(values,vocabulary=[]){
  const spellings=new Map(vocabulary.map(({label})=>[labelKey(label),label]));
  const labels=new Map();
  for(const value of values){
    const label=String(value).trim().normalize('NFC'),key=labelKey(label);
    if(label&&!labels.has(key))labels.set(key,spellings.get(key)||label);
  }
  return [...labels.values()];
}

export function validateLabels(values,vocabulary=[]){
  const labels=normalizeLabels(values,vocabulary);
  const invalid=labels.find(label=>!LABEL_PATTERN.test(label));
  if(invalid!==undefined)throw new Error(`Invalid tag "${invalid}": use up to 40 letters, digits, spaces, _ . / -, starting with a letter or digit.`);
  if(labels.length>20)throw new Error('A Skill can have at most 20 tags.');
  return labels;
}

export function tagVocabulary(rows){
  const tags=new Map();
  for(const row of rows)for(const label of normalizeLabels(row.labels||[])){
    const key=labelKey(label),entry=tags.get(key);
    if(entry)entry.count++;
    else tags.set(key,{label,count:1});
  }
  return [...tags.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
}
