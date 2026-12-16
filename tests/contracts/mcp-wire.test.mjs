import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import Ajv from 'ajv';
import {expect, it} from 'vitest';
import {server} from '../fixtures/isolated-cli.mjs';
import {workspace} from './fixture.mjs';

// The response fragment uses draft-07 keywords. The server emits text content only.
const ajv = new Ajv({formats: {byte: true}});
const schema = JSON.parse(fs.readFileSync(new URL('../fixtures/mcp-2026-07-28-responses.json', import.meta.url), 'utf8'));
ajv.addSchema(schema, 'mcp-responses');
const checks = Object.fromEntries([
  'DiscoverResult', 'ListToolsResult', 'CallToolResult',
  'JSONRPCResultResponse', 'JSONRPCErrorResponse', 'UnsupportedProtocolVersionError'
].map(name => [name, ajv.getSchema('mcp-responses#/$defs/' + name)]));
function assertSchema(name, value) {
  const check = checks[name];
  const valid = check(value);
  expect(valid, name + ': ' + ajv.errorsText(check.errors)).toBe(true);
}
const version = '2026-07-28';
const versionKey = 'io.modelcontextprotocol/protocolVersion';
const capabilitiesKey = 'io.modelcontextprotocol/clientCapabilities';
const serverKey = 'io.modelcontextprotocol/serverInfo';
const modern = (method, params = {}, protocolVersion = version) => ({
  method, params: {...params, _meta: {[versionKey]: protocolVersion, [capabilitiesKey]: {}}}
});
const legacy = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const initialize = protocolVersion => ({
  method: 'initialize', params: {protocolVersion, capabilities: {}, clientInfo: {name: 'wire-test', version: '1'}}
});
const status = {name: 'registry_status'};

it('RISK-E8-F1 F6T-03 serves schema-valid modern responses within the tools array budget', () => {
  const f = workspace();
  const [discovery, list, call, repeat, unknown, unsupported, rejectedProbe] = f.mcp([
    modern('server/discover'), modern('tools/list'), modern('tools/call', status), modern('tools/list'),
    modern('tools/call', {name: 'unadvertised'}), modern('tools/list', {}, '2099-01-01'),
    modern('server/discover', {}, '2099-01-01')
  ]);
  for (const [reply, name] of [
    [discovery, 'DiscoverResult'], [list, 'ListToolsResult'], [call, 'CallToolResult']
  ]) {
    assertSchema('JSONRPCResultResponse', reply);
    const {result} = reply;
    assertSchema(name, result);
    expect(result.resultType).toBe('complete');
    expect(result._meta[serverKey]).toEqual({name: 'pitbox-mcp', version: expect.any(String)});
  }
  expect(discovery.result).toMatchObject({supportedVersions: [version], capabilities: {tools: {}}});
  expect(list.result.tools).toHaveLength(8);
  expect(repeat.result.tools).toEqual(list.result.tools);
  expect(JSON.stringify(list.result.tools).length, 'tools array budget').toBeLessThanOrEqual(3500);
  expect(call.result.isError).toBeUndefined();
  expect(call.result.content).toEqual([{type: 'text', text: expect.any(String)}]);
  expect(unknown.error.code).toBe(-32602);
  assertSchema('JSONRPCErrorResponse', unknown);
  for (const reply of [unsupported, rejectedProbe]) {
    assertSchema('JSONRPCErrorResponse', reply);
    assertSchema('UnsupportedProtocolVersionError', reply);
    expect(reply.error.data).toMatchObject({supported: [version], requested: '2099-01-01'});
  }
});

it('RISK-E8-F1 keeps the original response shape for every legacy handshake', () => {
  const f = workspace();
  for (const protocolVersion of legacy) {
    const [init, list, call, ping] = f.mcp([
      initialize(protocolVersion), {method: 'notifications/initialized', id: undefined},
      {method: 'tools/list'}, {method: 'tools/call', params: status}, {method: 'ping'}
    ]);
    expect(init.result).toEqual({
      protocolVersion, capabilities: {tools: {}}, serverInfo: {name: 'pitbox-mcp', version: expect.any(String)},
      instructions: expect.any(String)
    });
    expect(list.result).toEqual({tools: expect.any(Array)});
    expect(list.result.tools).toHaveLength(8);
    expect(call.result).toEqual({content: [{type: 'text', text: expect.any(String)}]});
    expect(ping.result).toEqual({});
  }
});

it('RISK-E8-F1 rejects malformed modern requests and keeps mixed dialects independent', () => {
  const f = workspace();
  const replies = f.mcp([
    {method: 'server/discover', params: {_meta: []}},
    {method: 'tools/list', params: {_meta: {[versionKey]: version}}},
    modern('tools/list'),
    {method: 'tools/list'},
    initialize(legacy[0]),
    initialize(legacy[1]),
    modern('initialize'),
    modern('ping'),
    modern('logging/setLevel'),
    modern('notifications/roots/list_changed'),
    modern('unknown/method'),
    modern('tools/call', {name: 'registry_search', arguments: {query: 'x'.repeat(10000)}}),
    {method: 'tools/list'}
  ]);
  const errors = [[0, -32602], [1, -32602], [3, -32602], ...[6, 7, 8, 9, 10].map(i => [i, -32601])];
  for (const [index, code] of errors) expect(replies[index].error?.code, `reply ${index}`).toBe(code);
  expect(replies[2].result.resultType).toBe('complete');
  expect(replies[4].result.protocolVersion).toBe(legacy[0]);
  expect(replies[5]).toEqual({...replies[4], id: 6, result: {...replies[4].result, protocolVersion: legacy[1]}});
  expect(replies[11].result).toMatchObject({resultType: 'complete', isError: true});
  expect(JSON.parse(replies[11].result.content[0].text).code).toBe('invalid-arguments');
  expect(replies[12].result).toEqual({tools: replies[2].result.tools});
});

it('F6T-02 returns the base initialize reply on a second legacy handshake in the same process', () => {
  const f = workspace();
  const [first, second, list] = f.mcp([initialize(legacy[1]), initialize(legacy[2]), {method: 'tools/list'}]);
  // Base replies use the same response envelope and server metadata for both handshakes.
  expect(first).toMatchObject({jsonrpc:'2.0', id:1, result:{protocolVersion:legacy[1]}});
  expect(second).toEqual({jsonrpc:'2.0', id:2, result:{...first.result, protocolVersion:legacy[2]}});
  expect(list.result).toEqual({tools:expect.any(Array)});
});

it('F6T-04 keeps the base legacy result with unused array metadata and stays silent for notifications', () => {
  const f = workspace();
  const replies = f.mcp([
    initialize(legacy[0]), {method:'tools/list'}, {method:'tools/list', id:undefined},
    {method:'tools/list', params:{_meta:[]}}, {id:undefined}
  ]);
  expect(replies.map(reply => reply.id)).toEqual([1, 2, 4, null]);
  expect(replies[2].result).toEqual(replies[1].result);
  expect(replies[3].error.code).toBe(-32600);
});

it('F6T-05 omits unreadable IDs from modern errors and keeps legacy framing errors', () => {
  const f = workspace();
  const input = JSON.stringify({jsonrpc:'2.0', id:1, ...modern('tools/list')}) + '\n' +
    '{\n[]\n' + 'x'.repeat(1024 * 1024 + 1) + '\n' +
    JSON.stringify({jsonrpc:'2.0', id:null, ...modern('tools/list')}) + '\n' +
    JSON.stringify({jsonrpc:'2.0', id:2, ...initialize(legacy[0])}) + '\n{\n';
  const reply = spawnSync(process.execPath, [server], {cwd:f.base, env:f.env, input, encoding:'utf8', timeout:30000});
  expect(reply.status, reply.stderr).toBe(0);
  const [list, parse, batch, large, invalidId, init, legacyError] = reply.stdout.trim().split('\n').map(line => JSON.parse(line));
  expect(list.result.resultType).toBe('complete');
  for (const [errorReply, code] of [[parse, -32700], [batch, -32600], [large, -32600], [invalidId, -32600]]) {
    assertSchema('JSONRPCErrorResponse', errorReply);
    expect(errorReply).not.toHaveProperty('id');
    expect(errorReply.error.code).toBe(code);
  }
  expect(init.result.protocolVersion).toBe(legacy[0]);
  expect(legacyError).toEqual({jsonrpc:'2.0', id:null, error:{code:-32700, message:'parse error'}});
});
