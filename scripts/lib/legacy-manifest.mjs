import YAML from 'yaml';

// Pitbox 0.1.0 stored the Bundle field and two Bundle types under an older name. This is the one
// place that knows it: readers see `bundle`, and the next manifest write stores `bundle` without the old key.
const OLD_KEY='library';
const OLD_TYPES={library:'bundle','library-root':'bundle-root'};
const MAYBE_OLD=/^(?:library\s*:|artifact_type\s*:\s*['"]?library)/m;

// Accepts a manifest object, a YAML Document or manifest text and returns the same kind.
// An unchanged input is returned as is (same object, same text), so callers can detect an upgrade.
export function upgradeManifest(value){
  if(typeof value==='string'){
    if(!MAYBE_OLD.test(value))return value;
    const doc=YAML.parseDocument(value);
    return doc.errors.length||!upgradeDocument(doc)?value:String(doc);
  }
  if(YAML.isDocument(value)){upgradeDocument(value);return value;}
  if(!value||typeof value!=='object'||Array.isArray(value))return value;
  const oldKey=Object.hasOwn(value,OLD_KEY),oldType=Object.hasOwn(OLD_TYPES,String(value.artifact_type));
  if(!oldKey&&!oldType)return value;
  const next={};
  for(const [key,entry] of Object.entries(value)){
    if(key===OLD_KEY){if(!Object.hasOwn(value,'bundle'))next.bundle=entry;}
    else next[key]=key==='artifact_type'&&oldType?OLD_TYPES[entry]:entry;
  }
  return next;
}

function upgradeDocument(doc){
  if(!YAML.isMap(doc.contents))return false;
  let changed=false;
  const items=doc.contents.items;
  for(let index=items.length-1;index>=0;index--){
    const pair=items[index],key=YAML.isScalar(pair.key)?pair.key.value:pair.key;
    if(key===OLD_KEY){
      if(doc.has('bundle'))items.splice(index,1);
      else pair.key=doc.createNode('bundle');
      changed=true;
    }else if(key==='artifact_type'){
      const type=YAML.isScalar(pair.value)?pair.value.value:pair.value;
      if(Object.hasOwn(OLD_TYPES,String(type))){pair.value=doc.createNode(OLD_TYPES[type]);changed=true;}
    }
  }
  return changed;
}
