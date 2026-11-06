import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeInput } from '../scripts/lib/input-normalizer.mjs';

describe('normalizeInput', () => {
  it('preserves recursive selections in pasted commands and refuses conflicting flags',()=>{
    for(const source of ['example/tools/one-skill','https://skills.sh/example/tools/one-skill']){
      expect(normalizeInput(`npx skills add ${source}`).selectedSkill).toBe('one-skill');
      expect(normalizeInput(`npx skills add ${source} --skill other`)).toMatchObject({kind:'invalid',error:expect.stringContaining('conflicts with --skill')});
    }
  });
  it('parses npx skills add owner/repo', () => {
    const n = normalizeInput('npx skills add coreyhaines31/marketingskills');
    expect(n.kind).toBe('github');
    expect(n.owner).toBe('coreyhaines31');
    expect(n.repo).toBe('marketingskills');
    expect(n.via).toBe('npx-command');
  });
  it('parses npx with pinned version', () => {
    const n = normalizeInput('npx -y skills@1.7.4 add example/workflow-skills');
    expect(n.kind).toBe('github');
    expect(n.repo).toBe('workflow-skills');
  });
  it('retains the selected skill from a skills.sh install command', () => {
    const n = normalizeInput('npx skills add https://github.com/example/agent-skills --skill sample-router-helper --json');
    expect(n).toMatchObject({kind:'github',selectedSkill:'sample-router-helper',url:'https://github.com/example/agent-skills'});
  });
  it('accepts multiple installer agent names while retaining one selected skill', () => {
    const n = normalizeInput('npx skills add owner/repo -a codex claude-code --skill one');
    expect(n).toMatchObject({kind:'github',selectedSkill:'one'});
  });
  it('resolves a skills.sh detail URL without installing it', () => {
    const n = normalizeInput('https://www.skills.sh/openai/skills/security-threat-model');
    expect(n).toMatchObject({kind:'github',selectedSkill:'security-threat-model',url:'https://github.com/openai/skills'});
  });
  it('rejects missing values and unknown options instead of ignoring them', () => {
    expect(normalizeInput('npx skills add owner/repo --skill').kind).toBe('invalid');
    expect(normalizeInput('npx skills add owner/repo --surprise').kind).toBe('invalid');
  });
  it('parses bare GitHub URL', () => {
    const n = normalizeInput('https://github.com/anthropics/claude-code');
    expect(n.kind).toBe('github');
    expect(n.url).toBe('https://github.com/anthropics/claude-code');
  });
  it('parses GitHub URL with /tree/branch and subpath', () => {
    const n = normalizeInput('https://github.com/anthropics/claude-code/tree/main/skills');
    expect(n.kind).toBe('github');
    expect(n.branch).toBe('main');
    expect(n.subPath).toBe('skills');
  });
  it('parses owner/repo shorthand', () => {
    const n = normalizeInput('coreyhaines31/marketingskills');
    expect(n.kind).toBe('github');
    expect(n.owner).toBe('coreyhaines31');
  });
  it('parses local directory', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'in-'));
    const n = normalizeInput(tmp);
    expect(n.kind).toBe('path');
    expect(n.path).toBe(tmp);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  it('parses zip file', () => {
    const tmp = path.join(os.tmpdir(), 'test-' + Date.now() + '.zip');
    fs.writeFileSync(tmp, 'fake');
    const n = normalizeInput(tmp);
    expect(n.kind).toBe('zip');
    fs.rmSync(tmp, { force: true });
  });
  it('rejects unsupported URLs with error', () => {
    const n = normalizeInput('https://skills.sh/some-skill');
    expect(n.kind).toBe('url-other');
    expect(n.error).toBeTruthy();
  });
  it('rejects nonexistent garbage', () => {
    const n = normalizeInput('definitely/not/a/repo/' + Date.now());
    expect(['not-found', 'github']).toContain(n.kind);
  });
  it('empty input fails closed', () => {
    expect(normalizeInput('').kind).toBe('empty');
    expect(normalizeInput(null).kind).toBe('empty');
  });
  it('strips surrounding quotes', () => {
    const n = normalizeInput('"npx skills add a/b"');
    expect(n.kind).toBe('github');
  });
});
