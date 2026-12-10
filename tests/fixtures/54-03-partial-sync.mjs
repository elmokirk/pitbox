import fs from 'node:fs';
import path from 'node:path';
import {writeSkill} from './isolated-cli.mjs';

export const names = ['fixture-first', 'fixture-second', 'fixture-missing'];
export const pack = 'fixture-batch';
export const args = ['sync-all', '--skills', names.join(','), '--target', 'claude-code'];

export function partialSyncFixture(fixture) {
  fs.mkdirSync(path.join(fixture.home, '.claude'), {recursive: true});
  fixture.run(['init', fixture.root, '--adopt', 'none', '--yes']);
  for (const name of names) {
    const directory = path.join(fixture.root, 'skills/active/meta', name);
    writeSkill(directory, name);
    const source = path.join(directory, 'SKILL.md');
    fs.writeFileSync(source, fs.readFileSync(source, 'utf8').replace(
      '\n---\n', '\nmetadata: { author: example, version: 1.0.0, pitbox_schema_version: "1" }\n---\n'
    ));
    fs.writeFileSync(path.join(directory, 'skill.yaml'), [
      'schema_version: 1', 'name: ' + name, 'version: 1.0.0', 'author: example', 'category: meta',
      'library: null', 'lifecycle: active', 'publication: private', 'artifact_type: skill',
      'runtime_scope: portable', 'privacy: { personal_context: false, personal_workflow: false, personal_dependencies: false }',
      'customization: { supported: false }', 'dependencies: []', 'targets: [claude-code]', ''
    ].join('\n'));
  }
  fixture.run(['registry', 'build', '--yes']);
  fixture.apply(['pack', 'create', pack, '--members', names.join(',')]);
  const installer = path.join(fixture.env.PITBOX_NPM_CLI_DIR, 'npx-cli.js');
  const rejected = ['C:/Users/Example/private/notes.txt', 'ghp_' + 'a'.repeat(36)];
  const values = [...rejected, ...rejected.map(value => encodeURIComponent(value).replaceAll('_', '%5F'))];
  fs.writeFileSync(installer, fs.readFileSync(installer, 'utf8').replace(
    "'-a')),targets=", "'-a')).filter(name=>name!=='fixture-missing'),targets="
  ) + '\nconsole.error(' + JSON.stringify(values.join(' ')) + ');\n');
  return values;
}
