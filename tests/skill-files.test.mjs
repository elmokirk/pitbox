import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {skillFile} from '../scripts/lib/skill-files.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB8sAAAAASUVORK5CYII=','base64');
const skillName='fixture-skill';
let temporary,root,bundle,outside;
const seed=(file,content)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);};
const put=(file,content)=>seed(path.join(bundle,file),content);

beforeEach(()=>{
  const parent=process.platform==='win32'?path.join(os.tmpdir(),'opencode'):os.tmpdir();
  fs.mkdirSync(parent,{recursive:true});
  temporary=fs.mkdtempSync(path.join(fs.realpathSync(parent),'skill-files-'));
  root=path.join(temporary,'workspace');outside=path.join(temporary,'outside');
  bundle=path.join(root,'skills','active','engineering','fixture-folder');
  seed(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
  seed(path.join(root,'registry','harnesses.yaml'),'harnesses: {}\n');
  seed(path.join(root,'scripts','skillctl.mjs'),`import ${JSON.stringify(pathToFileURL(cli).href)};\n`);
  put('skill.yaml',`name: ${skillName}\nversion: 1.0.0\n`);
  put('SKILL.md',`---\nname: ${skillName}\n---\n# Fixture\n`);
  put('references/guide.md','# Reference\n');
  put('scripts/example.js','console.log("source only");\n');
  put('assets/pixel.PNG',png);
  seed(path.join(outside,'secret.txt'),'external secret');
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.resetModules();fs.rmSync(temporary,{recursive:true,force:true});});

function invoke(command,...args){
  const result=spawnSync(process.execPath,[cli,command,...args,'--json'],{cwd:root,encoding:'utf8',timeout:15000,maxBuffer:4*1024*1024,env:{...process.env,PITBOX_ROOT:root,HOME:temporary,USERPROFILE:temporary},shell:false});
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe('');
  return {status:result.status,body:JSON.parse(result.stdout)};
}
const read=file=>invoke('skill-file',skillName,'--file',file);

it('resolves through the registry path only when the live manifest confirms the name',()=>{
  const decoy=path.join(root,'skills','active','engineering','decoy');
  seed(path.join(decoy,'skill.yaml'),'name: other-skill\nversion: 1.0.0\n');
  seed(path.join(decoy,'SKILL.md'),'---\nname: other-skill\n---\n# Decoy\n');
  // A stale or tampered registry entry falls back to the live workspace walk.
  seed(path.join(root,'registry','skills.yaml'),`product: pitbox\nskills:\n  - name: ${skillName}\n    path: skills/active/engineering/decoy\n`);
  expect(skillFile(root,skillName,'SKILL.md').content).toContain('# Fixture');
  seed(path.join(root,'registry','skills.yaml'),`product: pitbox\nskills:\n  - name: ${skillName}\n    path: skills/active/engineering/fixture-folder\n`);
  expect(skillFile(root,skillName,'SKILL.md').content).toContain('# Fixture');
});
function snapshot(directory){
  return fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).map(entry=>{
    const file=path.join(directory,entry.name),stat=fs.lstatSync(file);
    return [entry.name,stat.isSymbolicLink()?fs.readlinkSync(file):stat.isDirectory()?snapshot(file):fs.readFileSync(file).toString('base64')];
  });
}

describe('canonical bundle CLI',()=>{
  it('lists actual relative bundle files and previews markdown, code and a signature-checked PNG without writes',()=>{
    const before=snapshot(root),listing=invoke('skill-files',skillName);
    expect(listing.status).toBe(0);
    expect(listing.body).toMatchObject({schema_version:1,command:'skill-files',ok:true,plan:[],actions:[],errors:[],warnings:[]});
    expect(listing.body.data).toEqual({name:skillName,truncated:false,files:expect.arrayContaining([
      {path:'SKILL.md',kind:'file',size:fs.statSync(path.join(bundle,'SKILL.md')).size},
      {path:'references/guide.md',kind:'file',size:12},
      {path:'scripts/example.js',kind:'file',size:28},
      {path:'assets/pixel.PNG',kind:'file',size:png.length}
    ])});
    expect(read('references/guide.md').body.data).toEqual({name:skillName,path:'references/guide.md',kind:'markdown',content:'# Reference\n',size:12});
    expect(read('scripts\\example.js').body.data).toEqual({name:skillName,path:'scripts/example.js',kind:'text',content:'console.log("source only");\n',size:28});
    expect(read('assets/pixel.PNG').body.data).toEqual({name:skillName,path:'assets/pixel.PNG',kind:'image',mime:'image/png',imageBase64:png.toString('base64'),size:png.length});
    expect(snapshot(root)).toEqual(before);
  });

  it('reports directory requests, missing names/files and extra arguments as bounded failures',()=>{
    for(const result of [read('references'),read('missing.txt'),invoke('skill-files','absent-skill'),invoke('skill-files'),invoke('skill-file',skillName),invoke('skill-files',skillName,'extra'),invoke('skill-file',skillName,'--file','SKILL.md','--yes')]){
      expect(result.status).not.toBe(0);
      expect(result.body.ok).toBe(false);
      expect(result.body.errors[0].message.length).toBeLessThan(200);
      expect(JSON.stringify(result.body)).not.toContain(root);
    }
    for(const name of [outside,'x'.repeat(1000)]){
      const result=invoke('skill-files',name);
      expect(result.body.command).toBe('skill-files');
      expect(result.body.errors[0].message).toBe('Invalid skill name');
      expect(JSON.stringify(result.body)).not.toContain(name);
    }
  });

  it('rejects traversal, mixed slash, drive, UNC, absolute and device paths',()=>{
    for(const file of ['../secret.txt','references/../../secret.txt','references\\..\\..\\secret.txt','references/..\\..\\secret.txt','/secret.txt','C:\\secret.txt','C:secret.txt','\\\\host\\share\\secret.txt',path.join(outside,'secret.txt'),'references//guide.md','references/./guide.md','references/guide.md:stream','NUL','references/.. /secret.txt','x'.repeat(1025)]){
      const result=read(file);
      expect(result.status,file).not.toBe(0);
      expect(result.body.command).toBe('skill-file');
      expect(result.body.errors[0].message).toBe('Invalid bundle-relative file path');
      expect(JSON.stringify(result.body)).not.toContain(outside);
    }
  });

  it('returns raw HTML/SVG source, never active markup or SVG images',()=>{
    for(const file of ['assets/source.html','assets/source.svg']){
      put(file,'<svg onload="alert(1)"><script>unsafe()</script></svg>');
      const result=read(file);
      expect(result.status).toBe(0);
      expect(result.body.data).toMatchObject({kind:'text',content:'<svg onload="alert(1)"><script>unsafe()</script></svg>'});
      expect(result.body.data.mime).toBeUndefined();expect(result.body.data.imageBase64).toBeUndefined();
    }
  });

  it('returns unsupported reasons without bytes for oversized, binary, invalid UTF-8, executables and shortcuts',()=>{
    const cases={
      'large.txt':Buffer.alloc(256*1024+1,65),'large.png':Buffer.alloc(1024*1024+1),
      'nul-content.txt':Buffer.from([65,0,66]),'control.txt':Buffer.from([65,1,66]),
      'bad-utf8.txt':Buffer.from([195,40]),'fake.png':Buffer.from('plain text'),
      'program.exe':Buffer.from('MZ program'),'program.txt':Buffer.from('MZ program'),
      'asset.url':Buffer.from('[InternetShortcut]\nURL=https://example.invalid/')
    };
    for(const [file,bytes] of Object.entries(cases)){
      put(file,bytes);
      const result=read(file);
      expect(result.status,file).toBe(0);
      expect(result.body.data).toMatchObject({name:skillName,path:file,kind:'unsupported',size:bytes.length,reason:expect.any(String)});
      expect(result.body.data.content).toBeUndefined();expect(result.body.data.imageBase64).toBeUndefined();
    }
    put('exact.txt',Buffer.alloc(256*1024,65));
    expect(read('exact.txt').body.data.kind).toBe('text');
    put('exact.png',Buffer.concat([png,Buffer.alloc(1024*1024-png.length)]));
    expect(read('exact.png').body.data.kind).toBe('image');
  });

  it('uses fixed JPEG/GIF/WebP signatures and rejects mismatched image types',()=>{
    for(const [file,bytes,mime] of [
      ['sample.jpeg',Buffer.from([255,216,255,224]),'image/jpeg'],
      ['sample.gif',Buffer.from('GIF89a'),'image/gif'],
      ['sample.webp',Buffer.from('RIFFxxxxWEBP'),'image/webp']
    ]){
      put(file,bytes);expect(read(file).body.data).toMatchObject({kind:'image',mime,imageBase64:bytes.toString('base64')});
    }
    put('mismatch.gif',png);expect(read('mismatch.gif').body.data.kind).toBe('unsupported');
  });

  it('blocks external and internal directory junctions without walking or reading through them',()=>{
    fs.symlinkSync(outside,path.join(bundle,'external-link'),process.platform==='win32'?'junction':'dir');
    fs.symlinkSync(path.join(bundle,'references'),path.join(bundle,'internal-link'),process.platform==='win32'?'junction':'dir');
    const listing=invoke('skill-files',skillName).body;
    expect(listing.data.files).toContainEqual({path:'external-link',kind:'blocked',size:0,reason:expect.any(String)});
    expect(listing.data.files).toContainEqual({path:'internal-link',kind:'blocked',size:0,reason:expect.any(String)});
    expect(listing.data.files.some(file=>file.path.includes('secret.txt'))).toBe(false);
    expect(listing.warnings).toContainEqual({type:'blocked-entry',message:expect.any(String)});
    for(const file of ['external-link/secret.txt','internal-link/guide.md']){
      const result=read(file);
      expect(result.status).not.toBe(0);
      expect(JSON.stringify(result.body)).not.toContain('external secret');
    }
  });

  it('rejects hard-linked files even when the lexical path is inside the bundle',()=>{
    fs.linkSync(path.join(outside,'secret.txt'),path.join(bundle,'hard-link.txt'));
    expect(read('hard-link.txt').status).not.toBe(0);
    expect(invoke('skill-files',skillName).body.data.files).toContainEqual({path:'hard-link.txt',kind:'blocked',size:0,reason:expect.any(String)});
  });

  it('blocks a file symlink when the platform permits creating one',context=>{
    try{fs.symlinkSync(path.join(outside,'secret.txt'),path.join(bundle,'file-link.txt'),'file');}
    catch(error){if(process.platform==='win32'&&error.code==='EPERM'){context.skip();return;}throw error;}
    expect(read('file-link.txt').status).not.toBe(0);
    expect(invoke('skill-files',skillName).body.data.files).toContainEqual({path:'file-link.txt',kind:'blocked',size:0,reason:expect.any(String)});
  });

  it('stops at the file/depth/fanout limits and explicitly marks partial trees',()=>{
    for(let i=0;i<520;i++)put(`many/file-${i}.txt`,'bounded');
    let result=invoke('skill-files',skillName).body;
    expect(result.data.files.length).toBe(512);expect(result.data.truncated).toBe(true);
    expect(result.warnings.some(warning=>warning.type==='file-limit')).toBe(true);
    fs.rmSync(path.join(bundle,'many'),{recursive:true});
    put('one/two/three/four/five/six/seven/eight/nine/too-deep.txt','hidden');
    put('one/two/three/four/five/six/seven/eight/at-limit.txt','visible');
    result=invoke('skill-files',skillName).body;
    expect(result.data.truncated).toBe(true);expect(result.warnings.some(warning=>warning.type==='depth-limit')).toBe(true);
    expect(result.data.files.some(file=>file.path.endsWith('too-deep.txt'))).toBe(false);
    expect(result.data.files.some(file=>file.path.endsWith('at-limit.txt'))).toBe(true);
    fs.rmSync(path.join(bundle,'one'),{recursive:true});
    for(let i=0;i<2050;i++)fs.mkdirSync(path.join(bundle,`empty-${i}`));
    result=invoke('skill-files',skillName).body;
    expect(result.data.truncated).toBe(true);expect(result.warnings.some(warning=>warning.type==='file-limit')).toBe(true);
  });

  it('discards bytes if a file is swapped to an external junction during a read',()=>{
    const original=fs.readSync;
    let swapped=false;
    vi.spyOn(fs,'readSync').mockImplementation((...args)=>{
      const count=original(...args);
      if(!swapped){swapped=true;fs.renameSync(path.join(bundle,'references'),path.join(bundle,'saved'));fs.symlinkSync(outside,path.join(bundle,'references'),process.platform==='win32'?'junction':'dir');}
      return count;
    });
    expect(()=>skillFile(root,skillName,'references/guide.md')).toThrow('Skill file unavailable');
  });
});

// The local UI ships in v0.1; handler tests require its source and prepared dependencies.
const hasUi=fs.existsSync(fileURLToPath(new URL('../ui/server/api/skill-files.get.ts',import.meta.url)));
describe.skipIf(!hasUi)('local bundle API',()=>{
  async function handlers(){
    vi.stubEnv('PITBOX_ROOT',root);
    vi.stubGlobal('defineEventHandler',handler=>handler);
    vi.stubGlobal('getQuery',event=>event.query);
    vi.stubGlobal('getRequestHeader',(event,key)=>event.headers[key]);
    vi.stubGlobal('createError',properties=>Object.assign(new Error(properties.statusMessage),properties));
    return {list:(await import('../ui/server/api/skill-files.get.ts')).default,read:(await import('../ui/server/api/skill-file.get.ts')).default};
  }
  const event=query=>({query,headers:{host:'localhost:3000'},node:{req:{socket:{remoteAddress:'127.0.0.1'}}}});

  it('returns the CLI data plus listing warnings with fixed argv and no projections',async()=>{
    const api=await handlers(),before=snapshot(root);
    expect(await api.list(event({name:skillName}))).toMatchObject({name:skillName,files:expect.any(Array),truncated:false,warnings:[]});
    expect(await api.read(event({name:skillName,file:'references\\guide.md'}))).toEqual({name:skillName,path:'references/guide.md',kind:'markdown',content:'# Reference\n',size:12});
    expect(snapshot(root)).toEqual(before);
  });

  it('rejects non-local requests and malformed/long query values before spawning',async()=>{
    const api=await handlers();
    for(const handler of [api.list,api.read]){
      const remote=event({name:skillName,file:'SKILL.md'});remote.headers.host='example.invalid';
      await expect(handler(remote)).rejects.toMatchObject({statusCode:403});
      const address=event({name:skillName,file:'SKILL.md'});address.node.req.socket.remoteAddress='192.0.2.1';
      await expect(handler(address)).rejects.toMatchObject({statusCode:403});
      for(const name of [undefined,['fixture-skill'],'x'.repeat(129),'--json',outside])await expect(handler(event({name,file:'SKILL.md'}))).rejects.toMatchObject({statusCode:400});
    }
    for(const file of [undefined,['SKILL.md'],'x'.repeat(1025),'--yes','nul\0.txt'])await expect(api.read(event({name:skillName,file}))).rejects.toMatchObject({statusCode:400});
    for(const file of ['../secret.txt',path.join(outside,'secret.txt')])await expect(api.read(event({name:skillName,file}))).rejects.toMatchObject({statusCode:422,data:{errors:[{message:'Invalid bundle-relative file path'}]}});
  });
});
