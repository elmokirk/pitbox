import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {bundleHash,loadWorkspace,normalizedBundleHash,recordForDir} from '../scripts/lib/workspace.mjs';
import {assertManifestCurrent} from '../scripts/lib/manifest.mjs';
import {hashTree,lfContent,lfBytes,sha256,walkFiles} from '../scripts/lib/hashing.mjs';

const roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});

// Fixture with files that exercise every hash filter (nested dir, pyc, __pycache__, .gitkeep, node_modules, .git).
function fixture(){
  const root=createWorkspaceFixture();
  roots.push(root);
  const dir=path.join(root,'skills','active','meta','sample-skill');
  fs.mkdirSync(path.join(dir,'refs','deep'),{recursive:true});
  fs.writeFileSync(path.join(dir,'refs','deep','a.md'),'alpha\n');
  fs.writeFileSync(path.join(dir,'refs','b.txt'),'beta');
  fs.writeFileSync(path.join(dir,'refs','deep','SKILL.md'),['---','name: nested','metadata:','  author: z','  keep: 1','---','body',''].join('\n'));
  fs.writeFileSync(path.join(dir,'.gitkeep'),'');
  fs.writeFileSync(path.join(dir,'x.pyc'),'binary');
  fs.mkdirSync(path.join(dir,'__pycache__'));
  fs.writeFileSync(path.join(dir,'__pycache__','y.txt'),'cache');
  return {root,dir};
}

// Expected values were captured from the implementation before the shared-helper refactor.
// behavior re-pinned for FINGERPRINT_VERSION 4 (line-ending neutral behavior hash, SB-1).
const EXPECTED={content:'561485439b7e1da6d88038a3ec23ddd6c2991d05f0dd73e5fda270a74d6349a6',behavior:'800cd55c999cca33cdca4a15954c99557175d3b743c45c48d9828383049acc05'};

describe('fingerprints stay byte-identical',()=>{
  it('matches both independent bundle hashes while reading each file once',()=>{
    const {root,dir}=fixture();
    const skill=path.join(dir,'SKILL.md');
    const nested=path.join(dir,'refs','deep','SKILL.md');
    // Include malformed UTF-8 so re-encoding the root metadata would change the content hash.
    fs.appendFileSync(skill,Buffer.from([0xFF,13,10]));
    fs.writeFileSync(nested,fs.readFileSync(nested,'utf8').replaceAll('\n','\r\n'));
    fs.writeFileSync(path.join(dir,'empty.txt'),'');
    fs.writeFileSync(path.join(dir,'binary.bin'),Buffer.from([0xFE,13,10]));
    fs.writeFileSync(path.join(dir,'nul.bin'),Buffer.from([0,13,10]));
    fs.writeFileSync(path.join(dir,'large.txt'),Buffer.from('x'.repeat(256*1024-1)+'\r\n'+'y\r\n'.repeat(350000)));
    const largeBinary=Buffer.alloc(1024*1024+1,0xFF);
    largeBinary.set([13,10,0],largeBinary.length-3);
    fs.writeFileSync(path.join(dir,'large.bin'),largeBinary);
    fs.writeFileSync(path.join(dir,'refs','skill.yaml'),'ignored nested manifest');
    // Both independent bundle hashes and the record fingerprint from 6c85608c.
    const content='48d0463499da019815fc6505a71389eedfd7f4449bc634a27897c40ec14732f6';
    expect(bundleHash(dir)).toBe(content);
    expect(normalizedBundleHash(dir)).toBe('fae6de7adc1318f1364ddf064a9bce5b01de292177f1a2d69b89df4af14c1a79');

    const reads=vi.spyOn(fs,'readFileSync');
    const directories=vi.spyOn(fs,'readdirSync');
    const opens=vi.spyOn(fs,'openSync');
    try{
      const record=recordForDir(root,dir);
      expect(record.contentSha256).toBe(content);
      expect(record.behaviorSha256).toBe('07f6688da898d96e1aa70b33648d1748f6e5eb4d5ada7665da75fa519e1339b4');
      expect(reads.mock.calls.filter(([file])=>file===skill||file===nested).map(([file])=>file)).toEqual([skill,nested]);
      expect(reads.mock.calls.filter(([file])=>file===path.join(dir,'refs','b.txt'))).toHaveLength(1);
      expect(directories.mock.calls.filter(([file])=>file===dir)).toHaveLength(1);
      for(const name of ['large.txt','large.bin']){
        expect(opens.mock.calls.filter(([file])=>file===path.join(dir,name))).toHaveLength(2);
      }
    }finally{reads.mockRestore();directories.mockRestore();opens.mockRestore();}
  });

  it('rejects an oversized nested SKILL.md transform',()=>{
    const {root,dir}=fixture();
    fs.writeFileSync(path.join(dir,'refs','deep','SKILL.md'),'x'.repeat(1024*1024+1));
    expect(()=>recordForDir(root,dir)).toThrow(/refs\/deep\/SKILL\.md: content transform exceeds 1 MiB/);
  });

  it('workspace content and behavior hashes',()=>{
    const {root,dir}=fixture();
    // Keep the original fixture bytes for the raw hash recorded before the refactor.
    const skill=path.join(dir,'SKILL.md');
    fs.writeFileSync(skill,fs.readFileSync(skill,'utf8').replace('pitbox_schema_version: "1"','schema_version: 1'));
    const record=loadWorkspace(root).find(item=>item.manifest.name==='sample-skill');
    expect(bundleHash(dir)).toBe(record.contentSha256);
    expect(record.contentSha256).toBe(EXPECTED.content);
    expect(record.behaviorSha256).toBe(EXPECTED.behavior);
  });

});

// The pre-streaming reference: read every file, transform, build rows, sort, hash once.
// hashTree must keep producing exactly this digest while never holding the tree in memory.
function referenceHashTree(dir,{include=()=>true,content=(rel,bytes)=>bytes}={}){
  const rows=[];
  walkFiles(dir,(file,entry)=>{
    if(!entry.isFile())return;
    const rel=path.relative(dir,file).replaceAll(path.sep,'/');
    if(!include(rel,file))return;
    const bytes=content(rel,fs.readFileSync(file));
    rows.push(Buffer.concat([Buffer.from(`${rel}\0${bytes.length}\0`),bytes,Buffer.from('\0')]));
  });
  rows.sort(Buffer.compare);
  return sha256(Buffer.concat(rows));
}

describe('hashTree streams with bounded memory',()=>{
  it('never reads an over-cap file whole and bounds every streamed chunk',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-hash-stream-'));
    roots.push(root);
    // ~1.5 MiB with CRLF pairs inside and spanning buffer seams, plus a binary NUL file.
    const line=10*1024;
    const big=Buffer.alloc(Math.floor(1.5*1024*1024/line)*line);
    for(let offset=0;offset<big.length;offset+=line){
      const chunk=Buffer.concat([Buffer.from(`row ${offset}\r\n`),Buffer.alloc(line-`row ${offset}\r\n`.length,0x61)]);
      chunk.copy(big,offset);
    }
    fs.writeFileSync(path.join(root,'big.md'),big);
    fs.writeFileSync(path.join(root,'binary.bin'),Buffer.concat([Buffer.from([0,1,2,13]),Buffer.alloc(4096,7)]));
    fs.writeFileSync(path.join(root,'a.txt'),'small\r\nfile\n');
    const expected=referenceHashTree(root,{content:(rel,bytes)=>lfBytes(bytes)});
    const expectedDefault=referenceHashTree(root);
    const readFile=fs.readFileSync;
    const whole=vi.spyOn(fs,'readFileSync').mockImplementation((file,...args)=>{
      if(String(file)===path.join(root,'big.md'))throw new Error('whole over-cap read');
      return readFile(file,...args);
    });
    const chunks=vi.spyOn(fs,'readSync');
    try{
      expect(hashTree(root,{content:lfContent})).toBe(expected);
      expect(hashTree(root)).toBe(expectedDefault);
      expect(chunks).toHaveBeenCalled();
      expect(chunks.mock.calls.every(([,buffer,,length])=>buffer.length<=256*1024&&length<=256*1024)).toBe(true);
    }finally{whole.mockRestore();chunks.mockRestore();}
  });
  it('refuses custom transforms on over-cap files instead of reporting false drift',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-hash-transform-'));roots.push(root);
    fs.writeFileSync(path.join(root,'SKILL.md'),'---\nname: oversized\ndescription: Fixture.\n---\n'+ 'x'.repeat(1024*1024));
    expect(()=>hashTree(root,{content:(_,bytes)=>Buffer.from(bytes.toString().replace('oversized','changed'))})).toThrow(/SKILL\.md: content transform exceeds 1 MiB/);
    expect(()=>normalizedBundleHash(root)).toThrow(/SKILL\.md: content transform exceeds 1 MiB/);
    fs.renameSync(path.join(root,'SKILL.md'),path.join(root,'reference.txt'));
    expect(normalizedBundleHash(root)).toBe(bundleHash(root));
  });
  it('fails closed past the file limit, naming it',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-hash-limit-'));
    roots.push(root);
    fs.writeFileSync(path.join(root,'SKILL.md'),'x');
    for(let i=0;i<1000;i++)fs.writeFileSync(path.join(root,`f${i}.txt`),'x');
    expect(()=>hashTree(root,{maxFiles:1000})).toThrow(/file limit \(1000\)/);
    expect(hashTree(root,{maxFiles:1001})).toBe(referenceHashTree(root));
  });
  it('fails closed past the depth limit, naming it, and never follows links',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-hash-depth-'));
    roots.push(root);
    const outside=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-hash-outside-'));
    roots.push(outside);
    fs.writeFileSync(path.join(outside,'linked.txt'),'linked content\n');
    let dir=root;
    for(let i=0;i<9;i++){dir=path.join(dir,`d${i}`);fs.mkdirSync(dir);}
    fs.writeFileSync(path.join(dir,'deep.txt'),'deep\n');
    fs.symlinkSync(outside,path.join(root,'a-dir-link'),'junction');
    expect(()=>hashTree(root,{maxDepth:8})).toThrow(/depth limit \(8\)/);
    // Within the limit, the linked directory contributes nothing: following it would
    // add linked.txt to the digest and break equality with the single-read reference.
    fs.rmSync(dir,{recursive:true,force:true});
    expect(hashTree(root,{maxDepth:8})).toBe(referenceHashTree(root));
  });
});
it('refuses a line-ending change to a reviewed manifest before writing',()=>{
  const {root,dir}=fixture();
  const record=loadWorkspace(root).find(item=>item.dir===dir);
  const changed=record.manifestText.includes('\r\n')?record.manifestText.replace('\r\n','\n'):record.manifestText.replace('\n','\r\n');
  fs.writeFileSync(record.manifestPath,changed);
  expect(()=>assertManifestCurrent(record)).toThrow(/Skill changed meanwhile/);
});
