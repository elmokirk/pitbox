// Compare physical paths so junctions and Windows casing cannot alias the package.
import fs from 'node:fs';
import path from 'node:path';

export function isPackageWorkspace(workspace,packageDir){
  // Source repositories and worktrees are also valid owner workspaces.
  if(fs.existsSync(path.join(packageDir,'.git')))return false;
  const physical=dir=>{
    const real=fs.realpathSync.native(path.resolve(dir));
    return process.platform==='win32'?real.toLowerCase():real;
  };
  const relative=path.relative(physical(packageDir),physical(workspace));
  return relative===''||relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);
}
export function assertExternalWorkspace(workspace,packageDir){
  if(isPackageWorkspace(workspace,packageDir))throw new Error('The Pitbox package directory and its subfolders cannot be a workspace. Run pitbox init in a separate folder, then start from that workspace.');
}
