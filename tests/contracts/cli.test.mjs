import fs from 'node:fs';
import path from 'node:path';
import {expect, it} from 'vitest';
import {callCli, golden, hex, workspace} from './fixture.mjs';

const envelope = golden('envelope');

it('preserves the public command syntax and flags advertised by the CLI', () => {
  // help all: the short help lists the stable commands only (plan 0.1.1 E1).
  const help = callCli(workspace(), ['help', 'all']);
  const syntax = help.data.sections.flatMap(section => section.commands.map(([command]) => command));
  expect(syntax).toEqual(expect.arrayContaining(golden('cli-routes')));
});

it.each([
  [['status'], 0, 'status'],
  [['sync', 'pitbox', '--target', 'pi'], 0, 'sync'],
  [['deactivate', 'pitbox', '--harness', 'pi'], 0, 'deactivate'],
  [['sync', 'absent', '--target', 'pi'], 1, 'sync absent']
])('preserves exit status and JSON v1 for %j', (args, status, command) => {
  const output = callCli(workspace(), args, status);
  expect(Object.keys(output)).toEqual(expect.arrayContaining(envelope.required));
  expect(output).toMatchObject({schema_version: envelope.schema_version, ok: status === 0, command});
  expect(new Date(output.generated_at).toISOString()).toBe(output.generated_at);
  for (const field of envelope.lists) expect(output[field]).toEqual(expect.any(Array));
});

it('reserves --agent and binds --yes to the reviewed plan reference', () => {
  const f = workspace();
  expect(callCli(f, ['sync', 'pitbox', '--agent', 'pi'], 1).errors[0].message).toContain('--agent');
  const args = ['sync', 'pitbox', '--target', 'pi', '--require-plan'];
  const preview = f.run(args);
  expect(preview.data.plan_ref).toEqual(hex);
  const leaf = path.join(f.home, '.pi/agent/skills/pitbox/SKILL.md');
  expect(fs.existsSync(leaf)).toBe(false);
  expect(callCli(f, [...args, '--yes', '--expect', '0'.repeat(64)], 1).errors[0].message).toMatch(/plan changed/i);
  expect(fs.existsSync(leaf)).toBe(false);
  callCli(f, [...args, '--yes', '--expect', preview.data.plan_ref]);
  expect(fs.readFileSync(leaf, 'utf8')).toMatch(/^---\r?\nname: pitbox\r?\n/);
});
