import fs from 'node:fs';
import path from 'node:path';
import {expect, it} from 'vitest';
import {callCli, json, tool, workspace} from './fixture.mjs';

it('initializes the global v1 settings file and reserves future keys', () => {
  const f = workspace();
  const expected = {schema_version: 1, preferences: {}};
  expect(json(f, 'registry/pitbox.settings.json')).toMatchObject(expected);
  expect(f.run(['settings', 'show']).data.settings).toMatchObject(expected);
  for (const key of ['discovery.enabled', 'usage.enabled', 'install_guard']) {
    expect(callCli(f, ['settings', 'set', 'preferences.' + key, 'true'], 1).ok).toBe(false);
  }
});

it('enables integration by default and respects both project settings paths over stdio', () => {
  const f = workspace();
  const project = path.join(f.home, 'test-project');
  fs.mkdirSync(path.join(project, '.pitbox'), {recursive: true});
  f.env.PITBOX_PROJECT = project;
  const write = (file, integration) => fs.writeFileSync(
    path.join(project, '.pitbox', file),
    JSON.stringify({schema_version: 1, preferences: {integration}})
  );
  const status = () => tool(f, 'registry_status');
  expect(status()).toMatchObject({total: 1});
  write('settings.json', {enabled: true, session_reminder: false});
  write('settings.local.json', {enabled: false, session_reminder: true});
  expect(f.run(['settings', 'show', '--effective']).data.effective['preferences.integration.session_reminder'])
    .toEqual({value: false, source: 'project', file: '.pitbox/settings.json'});
  expect.soft(status()).toMatchObject({code: 'PITBOX_DISABLED_IN_PROJECT', message: expect.any(String), hint: expect.any(String)});
  write('settings.json', {enabled: false, session_reminder: false});
  write('settings.local.json', {enabled: true, session_reminder: true});
  expect.soft(status()).toMatchObject({code: 'PITBOX_DISABLED_IN_PROJECT'});
  delete f.env.PITBOX_PROJECT;
  expect(status()).toMatchObject({total: 1});
});

it('shows the restricting source and previews and binds local settings writes', () => {
  const f = workspace();
  const project = fs.mkdtempSync(path.join(f.home, 'project-'));
  const dir = path.join(project, '.pitbox');
  const ignore = path.join(project, '.gitignore');
  f.env.PITBOX_PROJECT = project;
  const key = 'preferences.integration.session_reminder';
  const effective = () => f.run(['settings', 'show', '--effective']).data.effective;
  expect(effective()[key]).toEqual({value: true, source: 'default'});
  const args = ['settings', 'set', key, 'false', '--scope', 'local'];
  const preview = f.run(args);
  expect(preview.plan.map(step => step.target)).toEqual(['.pitbox', '.gitignore', '.pitbox/settings.local.json']);
  expect(fs.existsSync(dir)).toBe(false);
  fs.writeFileSync(ignore, '# changed after preview\n');
  const stale = callCli(f, [...args, '--yes', '--expect', preview.data.plan_ref], 1);
  expect(stale.errors[0]).toMatchObject({code: 'settings-plan-changed', hint: expect.any(String)});
  expect(fs.existsSync(dir)).toBe(false);
  f.apply(args);
  expect(fs.readFileSync(ignore, 'utf8')).toBe('# changed after preview\n/.pitbox/settings.local.json\n');
  expect(effective()[key]).toEqual({value: false, source: 'local', file: '.pitbox/settings.local.json'});
  expect(tool(f, 'registry_status')).toMatchObject({total: 1});
  const local = path.join(dir, 'settings.local.json');
  const written = fs.readFileSync(local, 'utf8');
  expect(f.apply(args).actions).toEqual([]);
  expect(fs.readFileSync(local, 'utf8')).toBe(written);
});

it('resolves global opt-out and reports ignored project preferences without echoing them', () => {
  const f = workspace();
  const project = fs.mkdtempSync(path.join(f.home, 'project-'));
  const dir = path.join(project, '.pitbox');
  fs.mkdirSync(dir);
  f.env.PITBOX_PROJECT = project;
  const token = 'https://example:synthetic-settings-secret@example.invalid';
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
    schema_version: 1, preferences: {integration: {enabled: true, session_reminder: true}, [token]: token}
  }));
  fs.writeFileSync(path.join(dir, 'settings.local.json'), JSON.stringify({
    schema_version: 1, preferences: {}, [token]: token
  }));
  f.apply(['settings', 'set', 'preferences.integration.enabled', 'false']);
  const result = f.run(['settings', 'show', '--effective']);
  expect(result.data.effective['preferences.integration.enabled']).toEqual({
    value: false, source: 'global', file: 'registry/pitbox.settings.json'
  });
  expect(result.warnings).toEqual(['project', 'local'].map(source =>
    expect.objectContaining({type: 'settings-keys-ignored', source})));
  expect(JSON.stringify(result)).not.toContain(token);
  expect(tool(f, 'registry_status')).toMatchObject({code: 'PITBOX_DISABLED_IN_PROJECT', source: 'global'});
  // A workspace created by 0.1.1 also carries history.auto_commit (plan 0.1.1 A2).
  expect(f.run(['settings', 'show']).data.settings.preferences).toEqual({history: {auto_commit: true}, integration: {enabled: false}});
});

it.each(['DISCOVERY.suggestions', 'discovery.suggestions ', 'discovery.min_score', 'usage.enabled', 'install_guard',
  'https://example:synthetic-settings-secret@example.invalid', 'file%3A%2F%2F%2FQ%3A%2Fsynthetic-settings-path'])(
  'refuses unknown or planned setting %s with structured, non-echoing errors', key => {
    const result = callCli(workspace(), ['settings', 'set', 'preferences.' + key, 'true'], 1);
    expect(result.errors).toEqual([{
      code: 'invalid-settings-input', message: 'The setting key is unknown or reserved.',
      hint: expect.any(String)
    }]);
    expect(JSON.stringify(result)).not.toContain(key);
  }
);
