// Match the pinned installer's exclusions, plus workspace metadata and build noise.
const ignored=new Set(['skill.yaml','metadata.json','.gitkeep','node_modules','.git','__pycache__','__pypackages__']);

// Names compare without regard to case: Windows and macOS folders treat Skill.yaml as skill.yaml.
export function isInstalledFile(relativePath){
  return relativePath.replaceAll('\\','/').split('/').every(part=>{
    const name=part.toLowerCase();
    return !ignored.has(name)&&!name.endsWith('.pyc');
  });
}

export const skipNonInstalledEntry=entry=>!isInstalledFile(entry.name);
