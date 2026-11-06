import {nearCollision} from './naming.mjs';

// Q6: near-collision detection between a source unit name and registry names.
export function findNearCollisions(sourceName,registryNames){
  const hits=[];
  for(const r of registryNames||[]){
    if(!r)continue;
    if(String(r).toLowerCase()===String(sourceName).toLowerCase()){hits.push(r);continue;}
    if(nearCollision(sourceName,r))hits.push(r);
  }
  return hits;
}