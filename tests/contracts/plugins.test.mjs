import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {expect, it} from 'vitest';
import pi from '../../plugins/pi/extensions/pitbox.js';
import opencodePlugin from '../../plugins/opencode/pitbox.js';
import {json, workspace} from './fixture.mjs';

const product = {root: fileURLToPath(new URL('../../', import.meta.url))};
const packageFile = file => json(product, file);
const tools = ['pitbox_search', 'pitbox_skill_detail'].sort();

it('pins package, native registries, MCP entries and hook keys', async () => {
  expect(packageFile('package.json')).toMatchObject({name: '@pitbox/cli', bin: {pitbox: 'scripts/skillctl.mjs'}});
  for (const file of ['.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json']) {
    expect(packageFile(file)).toMatchObject({name: 'pitbox', plugins: [{name: 'pitbox'}]});
  }
  for (const [folder, config] of [
    ['claude-code', '.claude-plugin/plugin.json'], ['codex', '.codex-plugin/plugin.json'], ['hermes', 'plugin.json']
  ]) {
    expect(packageFile('plugins/' + folder + '/' + config).name).toBe('pitbox');
  }
  for (const folder of ['claude-code', 'codex']) {
    expect(packageFile('plugins/' + folder + '/hooks/hooks.json').hooks.SessionStart).toEqual(expect.any(Array));
  }
  const registered = [], hooks = [];
  pi({on: name => hooks.push(name), registerTool: tool => registered.push(tool.name)});
  expect(hooks).toContain('before_agent_start');
  expect(registered.sort()).toEqual(tools);
  const opencode = await opencodePlugin.server({directory: product.root});
  expect(opencode['experimental.chat.system.transform']).toEqual(expect.any(Function));
  expect(Object.keys(opencode.tool).sort()).toEqual(tools);
});

it('starts a packaged MCP entry with PITBOX_PACKAGE and resolves PITBOX_ROOT', () => {
  const f = workspace();
  const {mcpServers: {pitbox}} = packageFile('plugins/codex/mcp.json');
  for (const file of ['plugins/claude-code/.mcp.json', 'plugins/hermes/mcp.json']) {
    expect(packageFile(file).mcpServers.pitbox).toEqual(expect.any(Object));
  }
  expect(pitbox.command).toBe('node');
  const result = spawnSync(process.execPath, pitbox.args, {
    cwd: f.base, env: {...f.env, PITBOX_PACKAGE: path.resolve(product.root)}, encoding: 'utf8', timeout: 10000,
    input: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'skill_detail', arguments: {name: 'pitbox'}}}) + '\n'
  });
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(JSON.parse(result.stdout).result.content[0].text)).toMatchObject({name: 'pitbox'});
});
