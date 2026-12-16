import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterEach, expect, it, vi} from 'vitest';
import * as module from '../../plugins/opencode/pitbox.js';
import {addDirectory, workspace} from './fixture.mjs';

afterEach(() => vi.unstubAllEnvs());

const oldWrapper = fs.readFileSync(new URL('../fixtures/opencode-wrapper-0.1.0.txt', import.meta.url), 'utf8')
  .replaceAll('\r\n', '\n')
  .replace('<plugin-url>', JSON.stringify(new URL('../../plugins/opencode/pitbox.js', import.meta.url).href));
const oldWrapperPath = env => path.join(env.XDG_CONFIG_HOME, 'opencode', 'plugins', 'pitbox.js');
function seedWrapper(env, text = oldWrapper) {
  const file = oldWrapperPath(env);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, text);
  return file;
}

// https://opencode.ai/docs/build/plugins/migrate-v1 and /docs/build/plugins/server, fetched 2026-12-15.
it('RISK-E8-F2 registers both plugin APIs and keeps Inbox text behind the shared gate', async () => {
  const f = workspace();
  for (const [key, value] of Object.entries(f.envOverrides)) vi.stubEnv(key, value);
  addDirectory(f, 'open-active');
  f.apply(['activate', 'open-active']);
  const marker = 'INBOX_ONLY_OPENCODE_TEXT';
  const source = path.join(f.root, 'ingest/raw/open-inbox');
  fs.mkdirSync(source, {recursive: true});
  fs.writeFileSync(path.join(source, 'SKILL.md'), `---\nname: open-inbox\ndescription: ${marker}\n---\n# ${marker}\n`);
  f.apply(['ingest-from', source, '--category', 'meta']);

  const tools = new Map(), hooks = new Map();
  const plugin = module.default;
  expect(plugin).toMatchObject({id: 'pitbox', setup: expect.any(Function), server: expect.any(Function)});
  await plugin.setup({
    location: {directory: f.base},
    tool: {transform: register => expect(register({add: tool => tools.set(tool.name, tool)})).toBeUndefined()},
    session: {hook: (name, handler) => hooks.set(name, handler)}
  });
  const v1 = await plugin.server({directory: f.base});
  const wrapperPath = seedWrapper(f.env);
  expect([...tools.keys()]).toEqual(['pitbox_search', 'pitbox_skill_detail']);
  expect(Object.keys(v1.tool)).toEqual([...tools.keys()]);
  const system = {system: []}, oldSystem = {system: []};
  await hooks.get('context')(system);
  await v1['experimental.chat.system.transform']({}, oldSystem);
  expect(oldSystem.system).toEqual([expect.stringContaining('read it first with the tool pitbox_skill_detail')]);
  expect(system.system).toEqual([{type: 'text', text: oldSystem.system[0]}]);

  for (const [name, required, args] of [
    ['pitbox_search', 'query', {query: 'open active'}],
    ['pitbox_search', 'query', {query: marker}],
    ['pitbox_skill_detail', 'name', {name: 'open-inbox', full: true}]
  ]) {
    const tool = tools.get(name);
    expect(tool.input).toEqual({type: 'object', additionalProperties: false, required: [required], properties: v1.tool[name].args});
    const {content} = await tool.execute(args);
    const legacy = await v1.tool[name].execute(args);
    expect(content).not.toContain(marker);
    expect(legacy).not.toContain(marker);
    const {generated_at: modernTime, ...modernPayload} = JSON.parse(content);
    const {generated_at: legacyTime, ...legacyPayload} = JSON.parse(legacy);
    expect(typeof modernTime).toBe(typeof legacyTime);
    expect(modernPayload).toEqual(legacyPayload);
    if (args.name) expect(modernPayload).toMatchObject({name: 'open-inbox', state: 'inbox', servable: false});
    else if (args.query === marker) expect(modernPayload.data.results).toEqual([]);
    else expect(modernPayload.data.results).toEqual(expect.arrayContaining([expect.objectContaining({name: 'open-active'})]));
  }
  const installed = await import(pathToFileURL(wrapperPath).href);
  const old = await installed.PitboxPlugin({directory: f.base});
  expect(Object.keys(old.tool)).toEqual([...tools.keys()]);
  const args = {name: 'open-inbox', full: true};
  const oldDetail = await old.tool.pitbox_skill_detail.execute(args);
  expect(oldDetail).toBe(await v1.tool.pitbox_skill_detail.execute(args));
  expect(oldDetail).not.toContain(marker);
});

it('F6T-01 previews and backs up the exact 0.1.0 wrapper and preserves a user edit', async () => {
  const f = workspace();
  const file = seedWrapper(f.env);
  const run = (...args) => f.run(['connect', 'opencode', '--plugin', ...args]);
  const preview = run();
  expect(preview.data.configFile).toBe(file);
  expect(preview.warnings).toEqual([]);
  expect(preview.plan).toEqual(expect.arrayContaining([
    expect.objectContaining({type:'write', target:file}),
    expect.objectContaining({type:'backup', target:`${file}.bak-<timestamp>`})
  ]));
  expect(fs.readFileSync(file, 'utf8')).toBe(oldWrapper);
  const result = run('--yes');
  expect(fs.readFileSync(result.data.backup, 'utf8')).toBe(oldWrapper);
  expect(fs.readFileSync(file, 'utf8')).toMatch(/export \{default\} from /);
  const installed = await import(pathToFileURL(file).href);
  expect(installed.default).toMatchObject({id: 'pitbox', setup: expect.any(Function), server: expect.any(Function)});
  expect(run('--yes').actions[0].result).toBe('already configured');

  const edited = oldWrapper + '// Keep my comment.\n';
  fs.writeFileSync(file, edited);
  expect(run().warnings).toEqual(expect.arrayContaining([expect.objectContaining({type:'connect-conflict'})]));
  expect(() => run('--yes')).toThrow(/review it manually/);
  expect(fs.readFileSync(file, 'utf8')).toBe(edited);
  expect(fs.readdirSync(path.dirname(file))).toHaveLength(2);
});

it('RISK-E8-F2 previews the exact MCP and plugin files and installs a default re-export', async () => {
  const f = workspace();
  const configHome = path.join(f.home, 'config with space ü');
  const env = {...f.env, XDG_CONFIG_HOME: configHome};
  const run = (...args) => f.run(['connect', 'opencode', ...args], {env}).data;
  const projectFile = path.join(f.base, 'opencode.json');
  const pluginFile = path.join(configHome, 'opencode', 'plugins', 'pitbox.js');
  expect(run().configFile).toBe(projectFile);
  expect(run('--plugin').configFile).toBe(pluginFile);
  expect(fs.existsSync(projectFile)).toBe(false);
  expect(fs.existsSync(pluginFile)).toBe(false);
  expect(run('--plugin', '--yes').configFile).toBe(pluginFile);
  expect(fs.readFileSync(pluginFile, 'utf8')).toMatch(/export \{default\} from /);
  const installed = await import(pathToFileURL(pluginFile).href);
  expect(installed.default).toMatchObject({id: 'pitbox', setup: expect.any(Function), server: expect.any(Function)});
  const globalFile = path.join(configHome, 'opencode', 'opencode.json');
  const nativeConfig = JSON.stringify({mcp: {servers: {pitbox: {type: 'local', command: ['existing']}}}});
  fs.writeFileSync(globalFile, nativeConfig);
  expect(run().configFile).toBe(globalFile);
  expect(() => run('--yes')).toThrow(/mcp\.servers\.pitbox/);
  expect(fs.readFileSync(globalFile, 'utf8')).toBe(nativeConfig);
  fs.writeFileSync(projectFile, '{}');
  expect(run('--yes').configFile).toBe(projectFile);
  expect(JSON.parse(fs.readFileSync(projectFile, 'utf8')).mcp.pitbox).toMatchObject({type: 'local', enabled: true});
});

it('RISK-F6T-06 connect keeps the indentation and line endings of an existing opencode.json', () => {
  const f = workspace();
  const file = path.join(f.base, 'opencode.json');
  const before = '{\r\n    "theme": "dark",\r\n    "mcp": {\r\n        "other": {"type": "local", "command": ["x"]}\r\n    }\r\n}\r\n';
  fs.writeFileSync(file, before);
  const applied = f.run(['connect', 'opencode', '--yes']).data;
  expect(applied.configFile).toBe(file);
  const after = fs.readFileSync(file, 'utf8');
  expect(after).toMatch(/^\{\r\n {4}"theme": "dark",\r\n/);
  expect(after.replaceAll('\r\n', '')).not.toContain('\n');
  const doc = JSON.parse(after);
  expect(doc.mcp.other).toEqual({type: 'local', command: ['x']});
  expect(doc.mcp.pitbox).toMatchObject({type: 'local', enabled: true});
});
