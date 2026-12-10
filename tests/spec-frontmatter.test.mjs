import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {expect,it} from 'vitest';
import {frontmatterText,legacyMetadataKeys,parseSkill,specWarnings} from '../scripts/lib/workspace.mjs';
import {isolatedCli} from './fixtures/isolated-cli.mjs';

// Strict readers such as PyYAML use YAML 1.1: unquoted 1, 1.0 or 2026-12-02 become numbers or dates.
const metadataAsYaml11=text=>YAML.parse(text.split('---\n')[1],{version:'1.1'}).metadata;
const allStrings=metadata=>Object.values(metadata).every(value=>typeof value==='string');

it('writes metadata values as strings that YAML 1.1 readers keep as strings',()=>{
  const text=frontmatterText({name:'demo',description:'Demo.',metadata:{
    version:'1.0',pitbox_schema_version:1,pitbox_created_at:'2026-12-02',flag:'yes',author:'example',note:'plain text'}});
  const metadata=metadataAsYaml11(text);
  expect(allStrings(metadata)).toBe(true);
  expect(metadata).toMatchObject({version:'1.0',pitbox_schema_version:'1',pitbox_created_at:'2026-12-02',flag:'yes'});
  expect(text).toContain('author: example');
  expect(text).toContain('note: plain text');
});

it('warns about Agent Skills specification limits',()=>{
  expect(specWarnings({name:'ok',description:'Fine.',metadata:{version:'1.0.0'}})).toEqual([]);
  const warnings=specWarnings({name:'a'.repeat(65),description:'d'.repeat(1025),metadata:{priority:3,version:1}});
  expect(warnings.join('\n')).toMatch(/name has 65 characters.*at most 64/);
  expect(warnings.join('\n')).toMatch(/description has 1025 characters.*at most 1024/);
  expect(warnings.join('\n')).toMatch(/metadata values must be strings \(priority\)/);
  expect(specWarnings({name:'ok',description:'Fine.',metadata:['x']})[0]).toMatch(/must be a map/);
});

it('imports a Skill with metadata the specification allows and mirrors only string values',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'source','spec-demo');
    fs.mkdirSync(source,{recursive:true});
    fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: spec-demo\ndescription: Spec example Skill. Use when testing metadata.\nlicense: Apache-2.0\nmetadata:\n  author: example-org\n  version: "1.0"\n---\n# Spec demo\n');
    f.apply(['add',source]);
    const skillMd=fs.readdirSync(f.root,{recursive:true}).map(file=>path.join(f.root,file))
      .find(file=>file.endsWith(path.join('spec-demo','SKILL.md')));
    const text=fs.readFileSync(skillMd,'utf8');
    const metadata=metadataAsYaml11(text);
    expect(allStrings(metadata),JSON.stringify(metadata)).toBe(true);
    expect(metadata).toMatchObject({pitbox_schema_version:'1',pitbox_created_at:expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)});
    expect(metadata.pitbox_updated_at).toBe(metadata.pitbox_created_at);
    expect(metadata).not.toHaveProperty('schema_version');
    expect(parseSkill(text).frontmatter.license).toBe('Apache-2.0');
    expect(specWarnings(parseSkill(text).frontmatter)).toEqual([]);
    const validate=f.run(['validate']);
    expect(JSON.stringify(validate.warnings??[])).not.toMatch(/Agent Skills specification|metadata values must be strings/);
  }finally{f.cleanup();}
},60000);

it('removes legacy keys only when Pitbox evidently wrote them',()=>{
  const manifest={schema_version:1,provenance_meta:{ingested_at:'2026-11-01T10:00:00Z',updated_at:'2026-12-01T10:00:00Z'}};
  expect(legacyMetadataKeys({schema_version:'1',created_at:'2026-11-01',updated_at:'2026-12-01'},manifest))
    .toEqual(['schema_version','created_at','updated_at']);
  // Author data: another schema value, an own creation date, a non-date updated_at.
  expect(legacyMetadataKeys({schema_version:'2',created_at:'2019-05-04',updated_at:'author note'},manifest)).toEqual([]);
  expect(legacyMetadataKeys({updated_at:'2020-05-04'},manifest)).toEqual([]);
});

it('import keeps unprefixed author metadata that looks like old Pitbox keys',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'source','author-keys');
    fs.mkdirSync(source,{recursive:true});
    const today=new Date().toISOString().slice(0,10);
    fs.writeFileSync(path.join(source,'SKILL.md'),`---
name: author-keys
description: Author metadata test. Use when testing.
metadata:
  schema_version: "1"
  created_at: "${today}"
  updated_at: "2020-05-04"
---
# Author keys
`);
    f.apply(['add',source]);
    const skillMd=fs.readdirSync(f.root,{recursive:true}).map(file=>path.join(f.root,file))
      .find(file=>file.endsWith(path.join('author-keys','SKILL.md')));
    const metadata=metadataAsYaml11(fs.readFileSync(skillMd,'utf8'));
    expect(metadata).toMatchObject({schema_version:'1',created_at:today,updated_at:'2020-05-04',pitbox_schema_version:'1'});
  }finally{f.cleanup();}
},60000);
