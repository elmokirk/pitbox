import fs from 'node:fs';
import path from 'node:path';

export function observeInstalledSkill(destination,skillName){
  try{
    const installed=path.join(destination,skillName);
    const isLink=fs.lstatSync(installed).isSymbolicLink();
    const resolved=fs.realpathSync(installed);
    const skillFile=path.join(resolved,'SKILL.md');
    if(fs.lstatSync(skillFile).isSymbolicLink()||!fs.realpathSync(skillFile).startsWith(resolved+path.sep)||!fs.statSync(skillFile).isFile())return 'missing';
    return isLink?'link':'copy';
  }catch{return 'missing';}
}
