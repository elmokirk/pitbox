import {it,expect} from 'vitest';
import fs from 'node:fs';
import YAML from 'yaml';

const dir=new URL('../.github/ISSUE_TEMPLATE/',import.meta.url);
const read=name=>YAML.parse(fs.readFileSync(new URL(name,dir),'utf8'));

it('collects reproducible bug reports with sanitized doctor diagnostics',()=>{
  const form=read('bug_report.yml');
  expect(form.labels).toContain('bug');
  for(const id of ['what-happened','reproduce','expected','os','node-version','pitbox-version','harness','doctor'])
    expect(form.body.find(field=>field.id===id)?.validations?.required,id).toBe(true);
  expect(form.body.find(field=>field.id==='doctor').attributes.description).toContain('pitbox doctor --json');
  expect(JSON.stringify(form.body)).toContain('Remove personal paths, names and private Skill content');
  expect(fs.existsSync(new URL('bug_report.md',dir))).toBe(false);
});

it('collects harness path evidence and problem-focused feature votes',()=>{
  const form=read('bug_report.yml');
  const field=form.body.find(field=>field.id==='harness-path');
  expect(field?.type).toBe('textarea');
  expect(field?.validations?.required).not.toBe(true);
  expect(field?.attributes.description).toContain('official documentation');
  expect(fs.existsSync(new URL('harness_path_report.yml',dir))).toBe(false);
  const vote=read('feature_vote.yml');
  expect(vote.labels).toContain('enhancement');
  expect(vote.body.find(field=>field.id==='problem')?.validations.required).toBe(true);
  expect(vote.body.find(field=>field.id==='proposal')?.validations.required).toBe(true);
  expect(fs.existsSync(new URL('feature_request.md',dir))).toBe(false);
});

it('R3.13 direct private security report',()=>{
  const config=read('config.yml');
  expect(config.blank_issues_enabled).toBe(false);
  expect(config.contact_links).toContainEqual(expect.objectContaining({
    name:'Report a security vulnerability',
    url:'https://github.com/elmokirk/pitbox/security/advisories/new'
  }));
  expect(config.contact_links).toContainEqual(expect.objectContaining({url:'https://github.com/elmokirk/pitbox/discussions'}));
});
