import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const run=(root,...args)=>{const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});return {...result,json:JSON.parse(result.stdout)};};
const labels=(root,name)=>YAML.parse(fs.readFileSync(path.join(root,'skills','active','meta',name,'skill.yaml'),'utf8')).provenance_meta.labels;

describe('provenance set --labels-map',()=>{
  it('binds a single-Skill preview to the actual workspace spelling',()=>{
    const root=createWorkspaceFixture();
    try{
      const preview=run(root,'provenance','set','sample-skill','--labels','design','--json');
      expect(preview.json.plan[0].fields.labels).toBe('design');
      expect(run(root,'provenance','set','sample-helper','--labels','Design','--yes','--json').json.ok).toBe(true);
      const stale=run(root,'provenance','set','sample-skill','--labels','design','--yes','--expect',preview.json.data.plan_ref,'--json');
      expect(stale.json.ok).toBe(false);
      expect(labels(root,'sample-skill')).toBeUndefined();
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('previews per-Skill tags, applies only the reviewed plan and rejects unsafe tags',()=>{
    const root=createWorkspaceFixture();
    try{
      const map=JSON.stringify({'sample-skill':['review',' team a ','review'],'sample-helper':[]});
      const preview=run(root,'provenance','set','--labels-map',map,'--json');
      expect(preview.status,preview.stderr).toBe(0);
      expect(preview.json.plan.filter(item=>item.type==='provenance')).toEqual([{type:'provenance',target:'sample-skill',fields:{labels:['review','team a']}},{type:'provenance',target:'sample-helper',fields:{labels:[]}}]);
      expect(labels(root,'sample-skill')).toBeUndefined();
      expect(run(root,'provenance','set','--labels-map',map,'--yes','--expect','0'.repeat(64),'--json').json.ok).toBe(false);
      const applied=run(root,'provenance','set','--labels-map',map,'--yes','--expect',preview.json.data.plan_ref,'--json');
      expect(applied.json.ok).toBe(true);
      expect(labels(root,'sample-skill')).toEqual(['review','team a']);
      expect(labels(root,'sample-helper')).toEqual([]);
      for(const bad of ['{"sample-skill":["a,b"]}','{"sample-skill":["-x"]}','[]','{"ghost":["x"]}'])expect(run(root,'provenance','set','--labels-map',bad,'--json').json.ok,bad).toBe(false);
      expect(run(root,'provenance','set','--labels-map',map,'--labels','x','--json').json.ok).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});

describe('provenance set --labels-map-file',()=>{
  const map='{"sample-skill":["Caf\u00e9"],"sample-helper":[]}';
  const utf16=Buffer.from(map,'utf16le');
  const withFixture=action=>{
    const root=createWorkspaceFixture(),temp=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'pitbox-labels-'));
    try{action(root,path.join(temp,'tag map.json'));}
    finally{
      fs.rmSync(root,{recursive:true,force:true});
      fs.rmSync(temp,{recursive:true,force:true});
    }
  };
  const fileArgs=file=>['provenance','set','--labels-map-file',file];

  it('shares the inline plan and applies it with the same plan reference',()=>withFixture((root,file)=>{
    fs.writeFileSync(file,map);
    const inline=run(root,'provenance','set','--labels-map',map,'--json').json;
    const preview=run(root,...fileArgs(file),'--json').json;
    expect(preview.plan).toEqual(inline.plan);
    expect(preview.data.plan_ref).toBe(inline.data.plan_ref);
    expect(run(root,...fileArgs(file),'--yes','--expect',inline.data.plan_ref,'--json').json.ok).toBe(true);
    expect(labels(root,'sample-skill')).toEqual(['Caf\u00e9']);
    expect(labels(root,'sample-helper')).toEqual([]);
    expect(fs.readFileSync(file,'utf8')).toBe(map);
  }));

  it.each([
    ['UTF-8 BOM',Buffer.from('\uFEFF'+map)],
    ['UTF-16 LE',Buffer.concat([Buffer.from([0xff,0xfe]),utf16])],
    ['UTF-16 BE',Buffer.concat([Buffer.from([0xfe,0xff]),Buffer.from(utf16).swap16()])]
  ])('decodes %s',(_name,bytes)=>withFixture((root,file)=>{
    fs.writeFileSync(file,bytes);
    const relative=path.relative(path.dirname(file),file);
    const result=spawnSync(process.execPath,[cli,...fileArgs(relative),'--json'],{
      cwd:path.dirname(file),encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}
    });
    expect(JSON.parse(result.stdout).plan[0].fields.labels).toEqual(['Caf\u00e9']);
  }));

  it.each([
    ['invalid UTF-8',Buffer.from([0xc3,0x28]),'labels-map-encoding'],
    ['UTF-16 without BOM',utf16,'labels-map-encoding'],
    ['invalid UTF-16',Buffer.from([0xff,0xfe,0x00,0xd8]),'labels-map-encoding'],
    ['UTF-32 BOM',Buffer.from([0xff,0xfe,0x00,0x00]),'labels-map-encoding'],
    ['NUL byte',map+'\0','labels-map-encoding'],
    ['oversize',Buffer.alloc(1024*1024+1),'labels-map-file'],
    ['non-object JSON','[]','labels-map-invalid'],
    ['unknown Skill','{"unknown-skill":["tag"]}','failed'],
    ['invalid tag','{"sample-skill":["-hidden-marker"]}','labels-map-invalid'],
    ['wrong tag type','{"sample-skill":[123]}','labels-map-invalid'],
    ['prototype key','{"__proto__":["tag"]}','labels-map-invalid'],
    ['constructor key','{"constructor":["tag"]}','labels-map-invalid']
  ])('rejects %s',(_name,bytes,code)=>withFixture((root,file)=>{
    fs.writeFileSync(file,bytes);
    const result=run(root,...fileArgs(file),'--json');
    expect(result.status).toBe(1);
    expect(result.json.errors[0].code).toBe(code);
    expect(result.stdout).not.toContain('hidden-marker');
    if(code==='labels-map-encoding')expect(result.json.errors[0].hint).toBe('Save the file as UTF-8');
  }));

  it('rejects missing files, directories, links, stdin and conflicting input',()=>withFixture((root,file)=>{
    const target=path.join(path.dirname(file),'source.json');
    fs.writeFileSync(target,map);
    const linked=path.join(path.dirname(file),'linked');
    fs.mkdirSync(path.join(path.dirname(file),'real'));
    fs.copyFileSync(target,path.join(path.dirname(file),'real','map.json'));
    fs.symlinkSync(path.join(path.dirname(file),'real'),linked,process.platform==='win32'?'junction':'dir');
    const hardlink=path.join(path.dirname(file),'hard.json');
    fs.linkSync(target,hardlink);
    for(const input of [file,path.dirname(file),path.join(linked,'map.json'),hardlink,'-']){
      expect(run(root,...fileArgs(input),'--json').json.errors[0].code).toBe('labels-map-file');
    }
    if(process.platform!=='win32'){
      fs.symlinkSync(target,file);
      expect(run(root,...fileArgs(file),'--json').json.errors[0].code).toBe('labels-map-file');
    }
    expect(run(root,...fileArgs(file),'--labels-map',map,'--json').json.errors[0].code).toBe('labels-map-conflict');
  }));

  it('rejects changing the map or other provenance fields after review',()=>withFixture((root,file)=>{
    fs.writeFileSync(file,map);
    const {plan_ref}=run(root,...fileArgs(file),'--json').json.data;
    const changedFields=run(root,...fileArgs(file),'--publication','eligible','--yes','--expect',plan_ref,'--json');
    expect(changedFields.json.errors[0]?.code).toBe('plan-stale');
    fs.writeFileSync(file,'{"sample-skill":["other"]}');
    const result=run(root,...fileArgs(file),'--yes','--expect',plan_ref,'--brief');
    expect(result.json.code).toBe('plan-stale');
    expect(result.stdout).not.toContain('tag map.json');
    const detail=run(root,'ops','show',result.json.op,'--json');
    expect(detail.json.errors[0].code).toBe('plan-stale');
    expect(detail.stdout).not.toContain('tag map.json');
    expect(labels(root,'sample-skill')).toBeUndefined();
  }));

  it('keeps fake secret content and its path out of diagnostics and ops show',()=>withFixture((root,file)=>{
    const secret='FAKE_PRIVATE_KEY_MARKER';
    fs.writeFileSync(file,'{"sample-skill":["caf\u00e9",'+secret+']}');
    for(const mode of [[],['--json'],['--brief']]){
      const result=spawnSync(process.execPath,[cli,...fileArgs(file),...mode],{
        encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}
      });
      expect(result.status).toBe(1);
      expect(result.stdout+result.stderr).toMatch(/labels-map-invalid.*byte offset 25/i);
      expect(result.stdout+result.stderr).not.toContain(secret);
      expect(result.stdout+result.stderr).not.toContain('tag map.json');
      if(mode[0]==='--brief'){
        const detail=run(root,'ops','show',JSON.parse(result.stdout).op,'--json');
        expect(detail.json.errors[0].code).toBe('labels-map-invalid');
        expect(detail.stdout+detail.stderr).not.toContain(secret);
        expect(detail.stdout+detail.stderr).not.toContain('tag map.json');
      }
    }
  }));

  it.skipIf(process.platform!=='win32')('uses Windows PowerShell 5.1 file encodings (powershell.exe is Windows-only)',()=>withFixture((root,file)=>{
    const script=[
      '$ErrorActionPreference = "Stop"',
      'if ($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1) { exit 2 }',
      "$map = '{\"sample-skill\":[\"Caf"+"' + [char]0xE9 + '\"],\"sample-helper\":[]}'",
      'Set-Content -LiteralPath $env:PITBOX_TEST_MAP -Value $map -Encoding UTF8',
      '& $env:PITBOX_TEST_NODE $env:PITBOX_TEST_CLI provenance set --labels-map-file $env:PITBOX_TEST_MAP --json',
      'if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }',
      '$map | Out-File -LiteralPath $env:PITBOX_TEST_MAP',
      '& $env:PITBOX_TEST_NODE $env:PITBOX_TEST_CLI provenance set --labels-map-file $env:PITBOX_TEST_MAP --json',
      'exit $LASTEXITCODE'
    ].join('; ');
    const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
      encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root,
      PITBOX_TEST_MAP:file,PITBOX_TEST_NODE:process.execPath,PITBOX_TEST_CLI:cli}});
    expect(result.status,result.stderr).toBe(0);
    const [utf8,utf16]=result.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line));
    expect(utf8.plan[0].fields.labels).toEqual(['Caf\u00e9']);
    expect(utf16.plan).toEqual(utf8.plan);
    expect(utf16.data.plan_ref).toBe(utf8.data.plan_ref);
  }));
});
