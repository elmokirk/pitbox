import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {buildInstallStatus} from '../scripts/lib/install-status.mjs';
import { loadWorkspace } from '../scripts/lib/workspace.mjs';

const roots=[];
afterEach(()=>{
  vi.restoreAllMocks();
  for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});
});

describe('search-only workspace read',()=>{
  it('reads skill metadata without hashing reference bundles',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-search-light-'));
    roots.push(root);
    const dir=path.join(root,'skills','active','engineering','your-skill');
    fs.mkdirSync(path.join(dir,'references'),{recursive:true});
    fs.writeFileSync(path.join(dir,'skill.yaml'),'name: your-skill\nversion: 1.0.0\nlifecycle: active\n');
    fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nname: your-skill\ndescription: Searchable example\n---\n');
    const binary=path.join(dir,'references','payload.bin');
    fs.writeFileSync(binary,Buffer.alloc(1024));
    const reads=[];
    const original=fs.readFileSync;
    vi.spyOn(fs,'readFileSync').mockImplementation((file,...args)=>{
      reads.push(String(file));
      return original(file,...args);
    });
    const records=loadWorkspace(root,{withBundleHashes:false});
    expect(buildInstallStatus(root).skills.map(skill=>skill.name)).toEqual(['your-skill']);
    expect(records.map(record=>record.manifest.name)).toEqual(['your-skill']);
    expect(reads).not.toContain(binary);
    expect(records[0].contentSha256).toBeUndefined();
  });
});
