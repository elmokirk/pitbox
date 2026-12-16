import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {expect, it} from 'vitest';
import {isolatedCli, writeSkill} from '../fixtures/isolated-cli.mjs';

it('isolates sibling projects and silences reminders without disabling tools', () => {
  const f = isolatedCli();
  const packageDir = fileURLToPath(new URL('../..', import.meta.url));
  try {
    delete f.env.PITBOX_PROJECT;
    f.run(['init', f.root, '--adopt', 'none', '--yes']);
    const project = path.join(f.home, 'disabled'), sibling = path.join(f.home, 'enabled');
    fs.mkdirSync(path.join(project, '.pitbox'), {recursive: true});
    fs.mkdirSync(sibling);
    const file = path.join(project, '.pitbox/settings.json');
    const configure = integration => fs.writeFileSync(file, JSON.stringify({schema_version: 1, preferences: {integration}}));
    const call = (name, args = {}) => f.mcp([{method: 'tools/call', params: {name, arguments: args}}])[0].result;
    const reminder = host => spawnSync(process.execPath, [path.join(packageDir, 'plugins', host, 'scripts/session-context.mjs')], {
      cwd: f.base, env: {...f.env, PITBOX_PACKAGE: packageDir}, input: '{}', encoding: 'utf8', timeout: 10000
    });
    configure({enabled: false});
    const audit = path.join(f.base, 'audit.mjs');
    const effects = path.join(f.base, 'effects.jsonl');
    fs.writeFileSync(audit, String.raw`
      import fs from 'node:fs';
      import path from 'node:path';
      import {syncBuiltinESMExports} from 'node:module';
      const root = ${JSON.stringify(f.root)};
      const append = fs.appendFileSync;
      for (const name of ['readFileSync', 'readdirSync', 'writeFileSync', 'appendFileSync', 'mkdirSync', 'renameSync', 'openSync']) {
        const original = fs[name];
        fs[name] = function (file, ...args) {
          if (typeof file === 'string' && path.isAbsolute(file)) {
            const relative = path.relative(root, file).split(path.sep).join('/');
            const bootstrap = name === 'readFileSync' && ['registry/skills.yaml', 'registry/pitbox.settings.json'].includes(relative);
            if (!bootstrap && !path.isAbsolute(relative) && !relative.startsWith('../')) {
              append(${JSON.stringify(effects)}, JSON.stringify({name, relative}) + '\n');
            }
          }
          return original.call(fs, file, ...args);
        };
      }
      syncBuiltinESMExports();
    `);
    const previousNodeOptions = f.env.NODE_OPTIONS;
    f.env.NODE_OPTIONS += ' --import=' + pathToFileURL(audit).href;
    f.env.PITBOX_PROJECT = project;
    for (const {name} of f.mcp([{method: 'tools/list'}])[0].result.tools) {
      const result = call(name);
      expect(result.isError).toBe(true);
      expect(JSON.parse(result.content[0].text)).toMatchObject({code: 'PITBOX_DISABLED_IN_PROJECT', source: 'project'});
    }
    expect(fs.existsSync(path.join(f.root, 'registry/_requests'))).toBe(false);
    expect(fs.existsSync(effects)).toBe(false);
    for (const host of ['claude-code', 'codex']) expect(reminder(host)).toMatchObject({status: 0, stdout: '', stderr: ''});
    f.env.PITBOX_PROJECT = sibling;
    expect(JSON.parse(call('registry_status').content[0].text)).toMatchObject({total: 1});
    expect(fs.readFileSync(effects, 'utf8')).toContain('skills/active');
    f.env.NODE_OPTIONS = previousNodeOptions;
    delete f.env.PITBOX_PROJECT;
    expect(f.run(['settings', 'show', '--effective']).warnings).toEqual(expect.arrayContaining([expect.objectContaining({message: 'Project not detected'})]));
    expect(JSON.parse(call('registry_status').content[0].text)).toMatchObject({total: 1});
    configure({session_reminder: false});
    f.env.PITBOX_PROJECT = project;
    expect(JSON.parse(call('registry_status').content[0].text)).toMatchObject({total: 1});
    for (const host of ['claude-code', 'codex']) expect(reminder(host)).toMatchObject({status: 0, stdout: '', stderr: ''});
  } finally {
    f.cleanup();
  }
}, 30000);

it('uses trusted binding and session directories in the Pi and OpenCode adapters', async () => {
  const f = isolatedCli();
  const previous = {...process.env};
  try {
    delete f.env.PITBOX_PROJECT;
    f.run(['init', f.root, '--adopt', 'none', '--yes']);
    const source = path.join(f.base, 'unloaded-skill');
    writeSkill(source, 'unloaded-skill');
    f.apply(['add', source]);
    f.apply(['activate', 'unloaded-skill']);
    const project = path.join(f.home, 'project');
    const metadata = path.join(project, '.pitbox');
    fs.mkdirSync(metadata, {recursive: true});
    fs.writeFileSync(path.join(metadata, 'settings.json'), JSON.stringify({
      schema_version: 1, preferences: {integration: {enabled: false}}
    }));
    Object.assign(process.env, f.env);
    delete process.env.PITBOX_PROJECT;
    const {default: registerPi} = await import('../../plugins/pi/extensions/pitbox.js');
    const {default:opencode} = await import('../../plugins/opencode/pitbox.js');
    const hooks = {}, tools = {};
    registerPi({on: (name, handler) => {hooks[name] = handler;}, registerTool: tool => {tools[tool.name] = tool;}});
    const plugin = await opencode.server({directory: project});
    const output = {system: ['existing']};
    await plugin['experimental.chat.system.transform']({}, output);
    expect(output.system).toEqual(['existing']);
    expect(hooks.before_agent_start({systemPrompt: 'existing'}, {cwd: project})).toBeUndefined();
    await expect(plugin.tool.pitbox_skill_detail.execute({name: 'pitbox'})).rejects.toMatchObject({
      code: 'PITBOX_DISABLED_IN_PROJECT', source: 'project'
    });
    await expect(tools.pitbox_skill_detail.execute('id', {name: 'pitbox'}, null, null, {cwd: project})).rejects.toMatchObject({
      code: 'PITBOX_DISABLED_IN_PROJECT', source: 'project'
    });
    process.env.PITBOX_PROJECT = f.home;
    const prompt = hooks.before_agent_start({systemPrompt: 'existing'}, {cwd: project}).systemPrompt;
    expect(prompt).toContain('existing\n\nPitbox registry Skills.');
    expect(prompt).toContain('\nunloaded-skill:');
    await expect(plugin.tool.pitbox_skill_detail.execute({name: 'pitbox'})).resolves.toContain('"name":"pitbox"');
  } finally {
    for (const key of Object.keys(process.env)) if (!Object.hasOwn(previous, key)) delete process.env[key];
    Object.assign(process.env, previous);
    f.cleanup();
  }
}, 30000);
