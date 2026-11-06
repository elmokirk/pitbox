export const words=value=>String(value||'').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)||[];

export function searchMatch(query,name,description,extra=''){
  const terms=[...new Set(words(query))];
  if(!terms.length)return 0;
  const document=new Set(words(`${name} ${description} ${extra}`));
  if(!terms.every(t=>document.has(t)))return 0;
  const normalizedName=words(name).join('-');
  const normalizedQuery=terms.join('-');
  if(normalizedName===normalizedQuery)return 1000;
  if(normalizedName.startsWith(normalizedQuery+'-'))return 100;
  return 1;
}
