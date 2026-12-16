// Plan 0.1.1, red team finding CL2-06: a workspace created by Pitbox 0.1.0 keeps the 0.1.0 operator Skill. doctor names
// it and prints one command that brings workspace and installed copy up to date through the normal update path.
import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {assertRestorable,captureOrigins,commandArgv,copyTree,createSandbox,removeTree,REPO} from './helpers/sandbox.mjs';

const OLD=path.join(REPO,'tests','fixtures','operator-skill-0.1.0');
const boxes=[];
afterEach(()=>{for(const sb of boxes.splice(0))sb.cleanup();});
const operatorCheck=sb=>sb.exec(['doctor','--verbose']).json.data.checks.find(check=>check.id==='operator-skill');

describe('operator Skill after an upgrade from 0.1.0',()=>{
  it('RISK-CL2-06 doctor names the 0.1.0 operator Skill and its printed command updates workspace and installed copy, restorably',()=>{
    const sb=createSandbox({name:'operator'});boxes.push(sb);
    expect(operatorCheck(sb).status).toBe('pass');
    // The 0.1.0 state: the old operator Skill committed in the workspace and installed for Claude Code.
    const dir=sb.skillDir('pitbox');
    removeTree(dir);copyTree(OLD,dir);
    expect(sb.git(['add','-A']).status).toBe(0);
    expect(sb.git(['commit','-qm','operator Skill of 0.1.0']).status).toBe(0);
    sb.apply(['sync','pitbox','--target','claude-code']);
    const installed=path.join(sb.installed('claude-code','pitbox'),'SKILL.md');
    expect(fs.readFileSync(installed,'utf8')).toContain('--library');

    const check=operatorCheck(sb);
    expect(check.status).toBe('warn');
    expect(check.message).toContain('Operator Skill pitbox 0.1.20 is older than the one this package ships (0.2.0)');
    const command=/pitbox update pitbox --from .+$/.exec(check.hint)[0];
    expect(sb.exec(['doctor'],{json:false}).text).toContain(command);
    const args=commandArgv(command).slice(1);
    const origins=captureOrigins([dir,sb.installed('claude-code','pitbox')]);
    const preview=sb.run(args);
    const applied=sb.run([...args,'--yes','--expect',preview.data.plan_ref]);
    expect(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8')).not.toContain('--library');
    expect(fs.readFileSync(installed,'utf8')).not.toContain('--library');
    expect(operatorCheck(sb).status).toBe('pass');
    assertRestorable(origins,applied,sb);
  },240000);
  it('RISK-F3T-07 an operator Skill the owner edited: doctor says the command replaces local changes, with no equal-version pair',()=>{
    const sb=createSandbox({name:'opedit'});boxes.push(sb);
    fs.appendFileSync(path.join(sb.skillDir('pitbox'),'SKILL.md'),'\nOwner rule.\n');
    const check=operatorCheck(sb);
    expect(check.status).toBe('warn');
    expect(check.message).toContain('local changes');
    expect(check.message).not.toMatch(/(\d+\.\d+\.\d+)\D+\1\)/);
    expect(check.hint).toContain('replaces');
  },240000);
});
