import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Installed-package fixture: product files only, no checkout's .git entry or private data.
export function createPackageFixture(parent){
  const repo=fileURLToPath(new URL('../..',import.meta.url));
  const pkg=path.join(parent,'package');
  fs.mkdirSync(pkg,{recursive:true});
  for(const dir of ['scripts','schemas'])fs.cpSync(path.join(repo,dir),path.join(pkg,dir),{recursive:true});
  fs.copyFileSync(path.join(repo,'package.json'),path.join(pkg,'package.json'));
  fs.mkdirSync(path.join(pkg,'registry'));
  fs.mkdirSync(path.join(pkg,'ui'));
  for(const file of ['harnesses.yaml','libraries.yaml'])fs.copyFileSync(path.join(repo,'registry',file),path.join(pkg,'registry',file));
  fs.symlinkSync(path.join(repo,'node_modules'),path.join(pkg,'node_modules'),process.platform==='win32'?'junction':'dir');
  return pkg;
}

export function nestHelperInBundle(root){
  const bundle=path.join(root,'skills/active/meta/sample-skill');
  const nested=path.join(bundle,'members/sample-helper');
  fs.mkdirSync(path.dirname(nested),{recursive:true});
  fs.renameSync(path.join(root,'skills/active/meta/sample-helper'),nested);
  return nested;
}

export function createWorkspaceFixture(parent=os.tmpdir()){
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(parent,'pitbox-workspace-fixture-')));
  const registry=path.join(root,'registry');
  fs.mkdirSync(registry,{recursive:true});
  fs.writeFileSync(path.join(registry,'skills.yaml'),'product: pitbox\nskills: []\n');
  fs.writeFileSync(path.join(registry,'harnesses.yaml'),'harnesses:\n  codex: {enabled: true}\n  opencode: {enabled: true}\n');
  fs.writeFileSync(path.join(registry,'libraries.yaml'),'libraries: {}\n');
  for(const name of ['sample-skill','sample-helper']){
    const dir=path.join(root,'skills','active','meta',name);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'skill.yaml'),`schema_version: 1\nname: ${name}\nversion: 1.0.0\nauthor: example\ncategory: meta\nlibrary: null\nlifecycle: active\npublication: private\nrepository: null\nartifact_type: skill\nruntime_scope: portable\nprivacy:\n  personal_context: false\n  personal_workflow: false\n  personal_dependencies: false\ncustomization:\n  supported: false\ndependencies: []\ntargets: [codex, opencode]\nmodule: null\nprovenance_meta:\n  layer: external\n  origin_url: https://github.com/example/skills\n`);
    fs.writeFileSync(path.join(dir,'SKILL.md'),`---\nname: ${name}\ndescription: Synthetic fixture skill.\nmetadata:\n  author: example\n  version: 1.0.0\n  pitbox_schema_version: "1"\n---\n# ${name}\n`);
  }
  return root;
}
