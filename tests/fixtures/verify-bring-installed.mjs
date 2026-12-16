import fs from 'node:fs';
import path from 'node:path';
import {expect} from 'vitest';
import {readOperations} from '../../scripts/lib/operations.mjs';
import {blocked, bringInstalledFixture, differing, high, installedInventory} from './bring-installed.mjs';

export function verifyBringInstalled() {
  const fixture = bringInstalledFixture();
  try {
    const {names} = fixture;
    const canary = 'ghp_'+'a'.repeat(36);
    fs.appendFileSync(path.join(fixture.home,'.agents/skills',high,'SKILL.md'), `\nApi_Key: "${canary}"\n`);
    const installed = () => installedInventory(fixture.home);
    const before = installed();
    const {units} = fixture.runFresh(['adopt', '--all', '--catalog']).data;
    expect(units.map(unit => unit.name).sort()).toEqual([...names, blocked, 'pitbox'].sort());
    expect(units.filter(unit => unit.state === 'identical' && unit.sources.length === 2)).toHaveLength(20);
    expect(units.find(unit => unit.name === differing)).toMatchObject({divergent:true, sources:expect.arrayContaining([expect.objectContaining({newest:true})])});
    expect(units.find(unit => unit.name === differing).sources).toHaveLength(3);
    expect(units.find(unit => unit.name === blocked).sources[0]).toMatchObject({source_id:null, errors:expect.any(Array)});
    const deselected = names[0];
    const expected = names.filter(name => name !== deselected);
    const selected = units.filter(unit => expected.includes(unit.name)).map(unit => (unit.sources.find(source => source.newest) || unit.sources[0]).source_id);
    const args = ['adopt', '--all', '--sources', selected.join(','), '--accept-findings'];
    const preview = fixture.runFresh(args);
    expect(preview.plan.find(item => item.target === high)?.scan.summary.high).toBeGreaterThan(0);
    expect(JSON.stringify(preview)).not.toContain(canary);
    // Plan 0.1.1 D1: accepting High findings non-interactively needs the owner's setting (the owner's hand edit).
    const settings = path.join(fixture.root, 'registry', 'pitbox.settings.json');
    const current = fs.existsSync(settings) ? JSON.parse(fs.readFileSync(settings, 'utf8')) : {schema_version: 1};
    fs.writeFileSync(settings, JSON.stringify({...current, preferences: {...current.preferences, approval: {high_findings: 'agent'}}}));
    const receipt = fixture.runFresh([...args, '--yes', '--expect', preview.data.plan_ref]);
    expect(receipt.data.items.filter(item => item.status === 'succeeded').map(item => item.skill).sort()).toEqual(expected);
    expect(receipt.data.skipped).toContainEqual(expect.objectContaining({name:deselected,reason:'not-selected'}));
    expect(receipt.data.items.filter(item => item.status === 'skipped')).toEqual(expect.arrayContaining([
      expect.objectContaining({skill:deselected,error:expect.objectContaining({message:'This Skill was left out of the selection.'})}),
      expect.objectContaining({skill:blocked,error:expect.objectContaining({code:'invalid-source'})}),
      expect.objectContaining({skill:'pitbox',error:expect.objectContaining({message:'This Skill already exists in the workspace.'})}),
    ]));
    expect(receipt.actions.find(item => item.target === high)?.accepted_high).toBe(true);
    expect(fs.readFileSync(path.join(fixture.root,'skills/inbox/knowledge',differing,'SKILL.md'),'utf8')).toContain('Differences in copy 3.');
    const operation = readOperations(fixture.root).last_operation;
    expect(operation).toMatchObject({kind: 'adopt --all', status: 'succeeded', done: expected.length, total: expected.length});
    expect([...operation.done_items].sort()).toEqual(expected);
    for (const surface of [receipt, operation, fixture.runFresh(['ops','log','400'])]) expect(JSON.stringify(surface)).not.toContain(canary);
    expect(installed()).toEqual(before);
  } finally {
    fixture.dispose();
  }
}
