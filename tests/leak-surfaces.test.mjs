import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {afterAll, beforeAll, expect, it, vi} from 'vitest';
import {cli, writeSkill} from './fixtures/isolated-cli.mjs';
import {addDirectory, golden, workspace} from './contracts/fixture.mjs';

const token = 'pitbox-leak-canary+2 /opaque=';
const tokenUrl = 'https://example.test/repo?AcCeSs_ToKeN=' + encodeURIComponent(token);
const oneLetterUrl = 'x://u:CANARY@example.test/';
const escapedUrl = String.raw`https:\/\/u:CANARY@example.test/`;
const proposal = {
  name: 'test-draft', description: 'Fixture draft', agent: 'example',
  files: [{path: 'SKILL.md', content: '---\nname: test-draft\ndescription: Fixture draft\n---\n'}]
};
let fixture, privateRoot;

const variants = value => [value, encodeURIComponent(value), encodeURIComponent(encodeURIComponent(value))];
function expectPrivate(value, surface = 'output') {
  const output = JSON.stringify(value).toLowerCase();
  const forms = [privateRoot, privateRoot.replaceAll('\\', '/'), pathToFileURL(privateRoot).href, token];
  for (const form of forms.flatMap(variants)) {
    expect(output.includes(JSON.stringify(form).slice(1, -1).toLowerCase()), surface + ': private fixture data escaped').toBe(false);
  }
}

beforeAll(() => {
  fixture = workspace({shared: true});
  privateRoot = path.join(fixture.root, 'Private Fixture');
  fs.mkdirSync(privateRoot);
  fs.writeFileSync(path.join(privateRoot, 'canary.txt'), token);
  addDirectory(fixture);
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fixture?.cleanup();
});

it('hides paths and URL credentials without decoding benign text', async () => {
  const {redact} = await import('../scripts/lib/redact.mjs');
  const marker = 'CANARY';
  const credentials = [
    'token="CANARY"', "PaSsWoRd : 'CANARY with spaces'", 'API-KEY = `CANARY`',
    '  api_key	:	"CANARY"', 'authorization: Bearer CANARY', 'BEARER = "CANARY"',
    'Cookie: "session=CANARY; mode=private"', 'set-cookie: session=CANARY; HttpOnly',
    '{"secret":"CANARY"}', "{'client-secret' : 'CANARY'}", 'passphrase=CANARY',
    'PASSWORD = "first\\"CANARY"', 'Bearer CANARY',
    {nested: [{PaSsWoRd: marker, Authorization: {raw: marker}, refresh_token: marker, cookie: [marker]}]},
    'https://example.test/?SECRET=' + encodeURIComponent(marker), 'Cookie: safe=1; session=CANARY',
    {nested: {'API-Key': marker, ' client_secret ': marker, apiKey: marker}},
    ...variants('https://fixture:first%40CANARY@' + 'example.test/path')
  ];
  const localPaths = [String.raw`C:\CANARY\data`, 'c:/CANARY/data', '/opt/CANARY/data',
    'file:///opt/CANARY/data', '~/CANARY/data', String.raw`~\CANARY\data`, String.raw`\\machine\share\CANARY`];
  const urlPaths = localPaths.flatMap(local => variants(local).flatMap(value => [
    'https://example.test/a?path=' + value + '&ok=1', 'https://example.test/a#path=' + value,
  ]));
  const rows = [
    ...[tokenUrl, encodeURIComponent(encodeURIComponent(tokenUrl)),
      'https://user:' + encodeURIComponent(token) + '@example.test/repo',
      'https://example.test/repo?client-secret  =  ' + encodeURIComponent(token)
    ].map(value => [value, 'fixture credential', 'fixture credential']),
    [String.raw`token=\"CANARY\"`, 'credential'],
    ['token=CANARY%20tail-canary', 'encoded credential'],
    ...[...variants(privateRoot), privateRoot.replaceAll('\\', '/'), '/opt/private fixture/data', '~/private fixture',
      String.raw`~\private`, String.raw`\\machine\share\secret`].map(value => ['Inspect (' + value + ').', 'masked path', 'unchanged']),
    [pathToFileURL(privateRoot).href, 'masked path', 'hidden URL'],
    ...localPaths.map(value => [value, 'masked path', value.startsWith('file:') ? 'hidden URL' : 'unchanged']),
    ...credentials.map(value => [value, 'credential']),
    ['prefix//machine/share/CANARY', 'path', 'unchanged'],
    ['token=\\"CANARY with spaces\\"', 'credential'],
    ["TOKEN : \\'CANARY with spaces\\'", 'credential'],
    ['token=\\`CANARY with spaces\\`', 'credential'],
    ['{\\"token\\":\\"CANARY with spaces\\"}', 'credential'],
    [String.raw`token=\"first\\\"CANARY with spaces\"`, 'credential'],
    [String.raw`token=\u0022CANARY with spaces\u0022`, 'credential'],
    ['https://example.test/?next=' + encodeURIComponent(' https://user:CANARY@other.test/a '), 'credential'],
    ['https://example.test/?next=https%3A%2F%2Fuser%3ACANARY%40other.test%2F', 'credential'],
    ['https://example.test/?next=' + encodeURIComponent('https://middle.test/?next=' + encodeURIComponent('https://user:CANARY@other.test/a')), 'credential'],
    ['//user:CANARY@example.test/path', 'credential'],
    [oneLetterUrl, 'credential', 'hidden URL'],
    [escapedUrl, 'credential', 'hidden URL'],
    ...variants('//host.example.test/C$/CANARY').map(value => [value, 'masked path', 'unchanged']),
    [String.raw`\\host.example.test\C$\CANARY`, 'masked path', 'unchanged'],
    ['//cdn.example.test/lib.js', 'unchanged', 'hidden URL'],
    [String.raw`https:\/\/cdn.example.test\/lib.js`, 'unchanged', 'hidden URL'],
    ['https://cdn.example.test/C$/lib.js', 'unchanged', 'hidden URL'],
    [String.raw`{"\u0074oken":"CANARY"}`, 'credential'],
    [String.raw`{"\u0074oken":"first\u0022CANARY with spaces"}`, 'credential'],
    [String.raw`{\u0022ToKeN" : "CANARY with spaces\u0022}`, 'credential'],
    [String.raw`{\u0022\u0074oken\u0022:\u0022CANARY with spaces\u0022,"safe":"caf\u00e9"}`,
      'escaped JSON credential'],
    [{'C:/CANARY/private': 'ok', '[path redacted]': 'existing'}, 'masked key', 'unchanged'],
    ['//example.test/path', 'unchanged', 'hidden URL'],
    ...urlPaths.map(value => [value, 'path']),
    ...variants('C:/CANARY/data').map(value => ['https://example.test/' + value, 'path']),
    ...variants('/opt/CANARY/data').map(value => ['https://example.test/a#' + value, 'path']),
    [String.raw`prefix\\machine\share\CANARY`, 'path', 'unchanged'],
    ['https://example.test/a%20b?q=caf%C3%A9&word=tokenization', 'unchanged'],
    ['https://example.test/a?q=https%3A%2F%2Fexample.test%2Fb&ref=registry%2Fpacks.yaml', 'unchanged'],
    ['https://example.test/a/?q=1#anchor', 'unchanged'],
    ['https://example.test/a?query=fixture%40example.test', 'unchanged'],
    ['https://example.test/a#topic/notes', 'unchanged'],
    ['Tokenization, monkey, passwordless and cookie-banner', 'unchanged'],
    [String.raw`{"\u0074okenization":"CANARY"}`, 'unchanged'],
    ['Inspect registry/packs.yaml (caf%C3%A9%20%25 done)', 'unchanged'],
    [{tokenization: marker, nested: [{description: marker, passwordless: true}]}, 'unchanged']
  ];
  for (const [index, [value, expected, cliExpected]] of rows.entries()) {
    for (const [surface, options, outcome] of [
      ['MCP/UI', {}, expected],
      ['CLI', {keepLocalPaths: true, hideUrls: true}, cliExpected ?? (/https?:\/\//.test(String(value)) ? 'hidden URL' : expected)]
    ]) {
      const result = redact(value, options);
      const label = surface + ' variant ' + index + ' (' + outcome + ')';
      if (outcome === 'unchanged') expect.soft(result, label).toEqual(value);
      else {
        expect.soft(JSON.stringify(result), label).not.toContain(marker);
        expect.soft(JSON.stringify(result), label).not.toContain('with spaces');
        if (outcome === 'hidden URL') expect.soft(result, label).toBe('[URL redacted]');
        if (outcome === 'masked path') expect.soft(result, label).toContain('[path redacted]');
        if (outcome === 'encoded credential') expect.soft(result, label).toBe('token=[token redacted]');
        if (outcome === 'escaped JSON credential') {
          expect.soft(result, label).toBe(String.raw`{\u0022\u0074oken\u0022:\u0022[token redacted]\u0022,"safe":"caf\u00e9"}`);
        }
        if (outcome === 'fixture credential') expectPrivate(result, label);
        if (outcome === 'masked key') expect.soft(result, label).toEqual({'[path redacted] (2)': 'ok', '[path redacted]': 'existing'});
      }
    }
  }
  const submitted = 'café-🌿';
  for (const form of variants(submitted)) {
    expect(redact('Refused ' + form + '. Retry the request.', {untrusted: [submitted]})).toBe('Refused [input redacted]. Retry the request.');
  }
});

// A folder named like a credential is a path segment, not an assignment: the reason stays readable (plan 0.1.1).
it('keeps a reason that names a folder called secret or token readable and still masks the assignment', async () => {
  const {redact} = await import('../scripts/lib/redact.mjs');
  for (const name of ['secret', 'token', 'password']) {
    for (const reason of [`skills/inbox/knowledge/${name}: missing required dependency x`, String.raw`skills\active\${name}: gone`]) {
      expect(redact(reason, {keepLocalPaths: true})).toBe(reason);
    }
    expect(redact(`${name}: CANARY`)).not.toContain('CANARY');
    expect(redact(`note ${name}=CANARY`)).not.toContain('CANARY');
  }
});

it('covers success and rejected input for all advertised MCP tools over stdio', () => {
  fixture.apply(['pack', 'create', 'mcp-fixture-pack', '--members', 'sample-skill']);
  fixture.run(['harness', 'audit']);
  const auditFile = path.join(fixture.root, 'registry', 'harness-audit.json');
  const audit = JSON.parse(fs.readFileSync(auditFile, 'utf8'));
  audit.review_note = 'Inspect ' + encodeURIComponent(encodeURIComponent(privateRoot)) + ' or ' + tokenUrl;
  audit[privateRoot] = 'audit key fixture';
  fs.writeFileSync(auditFile, JSON.stringify(audit));
  const skillFile = path.join(fixture.root, 'skills', 'inbox', 'meta', 'sample-skill', 'SKILL.md');
  const originalSkill = fs.readFileSync(skillFile);
  fs.appendFileSync(skillFile, '\nPrivate location: ' + privateRoot + '\n');
  const lifecycle = {skill: 'sample-skill', action: 'sync', reason: tokenUrl};
  const call = (name, args) => ({method: 'tools/call', params: {name, arguments: args}});
  const [queued] = fixture.mcp([call('lifecycle_request', lifecycle)]);
  const id = JSON.parse(queued.result.content[0].text).request_id;
  const cases = {
    registry_status: {}, registry_search: {query: 'sample'}, skill_detail: {name: 'sample-skill'},
    lifecycle_request: lifecycle, propose_skill: proposal, drift_report: {}, pack_list: {}, request_status: {id}
  };
  const [list, ...success] = fixture.mcp([{method: 'tools/list'}, ...Object.entries(cases).map(([name, args]) => call(name, args))]);
  fs.writeFileSync(skillFile, originalSkill);
  expect(Object.keys(cases).sort()).toEqual(list.result.tools.map(tool => tool.name).sort());
  for (const [index, name] of Object.keys(cases).entries()) {
    expect(success[index].result.isError, name).toBeUndefined();
    const result = JSON.parse(success[index].result.content[0].text);
    expectPrivate(result, name);
    if (name === 'drift_report') expect(Object.keys(result)).toEqual(expect.arrayContaining(golden('mcp-results').driftKeys));
    if (name === 'drift_report') expect(result).not.toHaveProperty('machine');
  }
  expectPrivate(fixture.mcp([call('registry_search', {query: tokenUrl})]), 'MCP encoded query');
  const preload = path.join(fixture.base, 'seed-mcp-results.mjs');
  fs.writeFileSync(preload, [
    "import {registerHooks} from 'node:module';",
    'const fixtureSource = ' + JSON.stringify(seedOutput.toString() + '\nconst canary = ' + JSON.stringify('token="' + token + '" ' + encodeURIComponent(encodeURIComponent(privateRoot))) + ';\n') + ';',
    "registerHooks({load(url, context, nextLoad) {",
    "  const result = nextLoad(url, context);",
    "  if (!url.endsWith('/scripts/mcp-server.mjs')) return result;",
    "  const source = String(result.source);",
    "  const seam = 'const fields={...res},text={};';",
    "  if (!source.includes(seam)) throw new Error('MCP output fixture could not seed results');",
    "  return {...result, source: source.replace(seam, fixtureSource + 'const fields={...seedOutput(res,canary)},text={};')};",
    "}});"
  ].join('\n'));
  const options = fixture.env.NODE_OPTIONS;
  fixture.env.NODE_OPTIONS += ' --import=' + pathToFileURL(preload).href;
  try {
    const seeded = fixture.mcp(Object.entries(cases).map(([name, args]) => call(name, args)));
    for (const [index, name] of Object.keys(cases).entries()) {
      expect(seeded[index].result.isError, name).toBeUndefined();
      const result = JSON.parse(seeded[index].result.content[0].text);
      const leaves = outputLeaves(result);
      expect(leaves.length, name).toBeGreaterThan(0);
      for (const leaf of leaves) expect(leaf, name).toContain('[token redacted]');
      expectPrivate(result, name);
    }
  } finally { fixture.env.NODE_OPTIONS = options; }
  const rejected = fixture.mcp(Object.keys(cases).map(name => call(name, {[tokenUrl]: privateRoot})));
  for (const reply of rejected) {
    expect(reply.result.isError).toBe(true);
    const payload = JSON.parse(reply.result.content[0].text);
    expect(payload).toMatchObject({code: 'invalid-arguments', message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/)});
    expectPrivate(payload);
  }
  const queue = path.join(fixture.root, 'registry', '_requests');
  for (const prefix of ['req', 'prop']) fs.writeFileSync(path.join(queue, prefix + '-corrupt.json'), '{' + tokenUrl);
  const corrupt = fixture.mcp([call('lifecycle_request', lifecycle), call('propose_skill', proposal)]);
  for (const prefix of ['req', 'prop']) fs.unlinkSync(path.join(queue, prefix + '-corrupt.json'));
  for (const reply of corrupt) {
    expect(reply.result.isError).toBe(true);
    const payload = JSON.parse(reply.result.content[0].text);
    expect(payload).toMatchObject({code: 'invalid-manifest', message: expect.stringContaining('registry/_requests/'), hint: expect.stringMatching(/\S/)});
    expectPrivate(payload);
  }
});

it('keeps project-disabled MCP error metadata free of local paths', () => {
  fs.mkdirSync(path.join(privateRoot, '.pitbox'));
  fs.writeFileSync(path.join(privateRoot, '.pitbox/settings.json'), JSON.stringify({
    schema_version: 1, preferences: {integration: {enabled: false}}
  }));
  const projectFixture = workspace();
  projectFixture.env.PITBOX_PROJECT = privateRoot;
  const [reply] = projectFixture.mcp([{method: 'tools/call', params: {name: 'registry_status', arguments: {}}}]);
  expect(reply.result.isError).toBe(true);
  const payload = JSON.parse(reply.result.content[0].text);
  expect(payload).toMatchObject({
    code: 'PITBOX_DISABLED_IN_PROJECT', source: 'project', project: 'environment',
    message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/)
  });
  expectPrivate(payload, 'MCP project-disabled error');
});

it('hides rejected workspace overrides and keeps actionable init paths in text and JSON', () => {
  expectPrivate(fixture.run(['pack', 'list']));
  const credentialUrl = 'ssh://example-user:' + encodeURIComponent(token) + '@example.test/repo';
  const nestedUrl = 'https://example.test/?next=' + encodeURIComponent(credentialUrl);
  const relativeUrl = '//example-user:' + encodeURIComponent(token) + '@example.test/repo';
  const urls = [tokenUrl, credentialUrl, nestedUrl, relativeUrl, oneLetterUrl, escapedUrl];
  for (const target of [privateRoot, encodeURIComponent(encodeURIComponent(privateRoot)), ...urls]) {
    for (const format of [[], ['--json']]) {
      const reply = spawnSync(process.execPath, [cli, 'registry', 'check', ...format], {
        cwd: fixture.base, env: {...fixture.env, PITBOX_ROOT: target}, encoding: 'utf8', timeout: 20000
      });
      expect(reply.status).toBe(1);
      expect(reply.stdout || reply.stderr).toMatch(/PITBOX_ROOT/);
      const diagnostic = format.length ? JSON.parse(reply.stdout).errors[0] : reply.stderr;
      expectPrivate(diagnostic, 'CLI invalid workspace');
      expect(JSON.stringify(diagnostic)).not.toContain(target);
      expect(JSON.stringify(diagnostic)).not.toContain('example.test');
      expect(JSON.stringify(diagnostic)).not.toContain('CANARY');
      expect(format.length ? diagnostic.hint : diagnostic).toContain('pitbox init');
    }
  }
  for (const format of [[], ['--json']]) {
    const reply = spawnSync(process.execPath, [cli, 'init', privateRoot, '--yes', ...format], {
      cwd: fixture.base, env: fixture.env, encoding: 'utf8', timeout: 20000
    });
    expect(reply.status).toBe(1);
    const diagnostic = format.length ? JSON.parse(reply.stdout).errors[0].message : reply.stderr;
    expect(diagnostic).toContain(privateRoot + ' is not empty');
  }
});

it('reports invalid manual update sources without echoing the --from value', () => {
  const sources = ['manual-' + token, tokenUrl, path.join(privateRoot, 'canary.txt')];
  for (const source of sources) {
    for (const format of [[], ['--json']]) {
      const reply = spawnSync(process.execPath, [cli, 'update', 'pitbox', '--from', source, ...format], {
        cwd: fixture.base, env: fixture.env, encoding: 'utf8', timeout: 20000
      });
      expect(reply.status).toBe(1);
      const output = reply.stdout + reply.stderr;
      expectPrivate(output, 'CLI update --from');
      expect(output).not.toContain(source.split('?')[0]);
      expect(output).not.toContain('manual-');
      if (format.length) {
        expect(JSON.parse(reply.stdout).errors).toEqual([{
          code: 'invalid-source', message: expect.stringContaining('--from'), hint: expect.stringContaining('local Skill folder')
        }]);
      } else {
        expect(reply.stderr).toMatch(/^invalid-source: .*--from/);
        expect(reply.stderr).toMatch(/\nTIP: .*local Skill folder/);
      }
    }
  }
});

it('keeps the local sync restore path and masks credentials in its cause', () => {
  const sync = workspace();
  const args = ['sync', 'pitbox', '--target', 'claude-code'];
  sync.apply(args);
  const installed = path.join(sync.home, '.claude', 'skills', 'pitbox', 'SKILL.md');
  const original = fs.readFileSync(installed, 'utf8').replace(/version: [^\n]+/, 'version: 0.0.0');
  fs.writeFileSync(installed, original);
  const preview = sync.run(args);
  fs.writeFileSync(path.join(sync.env.PITBOX_NPM_CLI_DIR, 'npx-cli.js'), 'process.exit(1);');
  const fault = path.join(sync.base, 'restore-fault.mjs');
  const quotedCredential = 'password="restore-canary"';
  fs.writeFileSync(fault, `import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
// Inject through the product's fs-safe module, the same instance the CLI loads.
const main=process.argv[1]&&fs.existsSync(process.argv[1])?fs.realpathSync(process.argv[1]):'';
const safe=/skillctl\\.mjs$/.test(main)
  ?(await import(pathToFileURL(path.join(path.dirname(main),'lib','fs-safe.mjs')).href)).fsSafeHooks:null;
    if (safe) {
      const copy = safe.copyPath;
      safe.copyPath = (source, ...args) => {
        if (String(source).includes('_backups')) throw new Error(${JSON.stringify('Restore copy denied: ' + privateRoot + ' with ' + quotedCredential + ' via ' + tokenUrl)});
        return copy(source, ...args);
      };
    }
  `);
  const reply = spawnSync(process.execPath, [cli, ...args, '--yes', '--expect', preview.data.plan_ref, '--json'], {
    cwd: sync.base, env: {...sync.env, NODE_OPTIONS: sync.env.NODE_OPTIONS + ' --import=' + pathToFileURL(fault).href},
    encoding: 'utf8', timeout: 20000
  });
  expect(reply.status).toBe(1);
  const {errors} = JSON.parse(reply.stdout);
  expect(errors[0].message).toContain('Restore copy denied: ' + privateRoot + ' with password="[token redacted]" via [URL redacted]');
  expect(errors[0].message).toContain('registry/_backups/pitbox/');
  expect(errors[0].message).not.toContain('example.test');
  expect(errors[0].message).not.toContain(encodeURIComponent(token));
  const backups = path.join(sync.root, 'registry', '_backups', 'pitbox');
  expect(fs.readFileSync(path.join(backups, fs.readdirSync(backups)[0], 'SKILL.md'), 'utf8')).toBe(original);
});

function seedOutput(value, canary) {
  if (Array.isArray(value)) return value.map(entry => seedOutput(entry, canary));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, seedOutput(entry, canary)]));
  }
  return value === undefined ? value : canary;
}

function outputLeaves(value) {
  return value && typeof value === 'object' ? Object.values(value).flatMap(outputLeaves) : [value];
}

async function uiDispatcher() {
  const h3 = await import('../ui/node_modules/h3/dist/index.mjs');
  const plugin = (await import('../ui/server/plugins/error-boundary.ts')).default;
  const hooks = new Map();
  const app = h3.createApp({onBeforeResponse: async (event, response) => {
    const redactResponse = hooks.get('beforeResponse');
    if (h3.getRequestHeader(event, 'x-seed-output') && event.node.res.statusCode === 200) {
      const seeded = {...response, body: seedOutput(response.body, 'token="' + token + '" ' + privateRoot)};
      await redactResponse(event, response);
      await redactResponse(event, seeded);
      response.body = {original: response.body, seeded: seeded.body};
      return;
    }
    return redactResponse(event, response);
  }});
  plugin({h3App: app, hooks: {hook: (name, handler) => hooks.set(name, handler)}});
  const router = h3.createRouter();
  const modules = import.meta.glob('../ui/server/api/**/*.ts');
  const routes = Object.keys(modules).map(key => key.slice('../ui/server/api/'.length, -3));
  const handlers = await Promise.all(Object.values(modules).map(load => load()));
  for (const [index, name] of routes.entries()) {
    const [route, method] = name.split('.');
    router[method]('/api/' + route, handlers[index].default);
  }
  router.post('/api/test-error-result', h3.defineEventHandler(async event => {
    const {queryInput, bodyInput} = {...h3.getQuery(event), ...await h3.readBody(event)};
    h3.setResponseStatus(event, 422);
    return {server: 'blocked', clientConnection: 'unknown', error: {code: 'agent-probe-invalid-body',
      message: 'Rejected ' + queryInput + ' and ' + bodyInput, hint: 'Retry the request.'},
      diagnostics: {path: encodeURIComponent(encodeURIComponent(privateRoot)), authorization: token}};
  }));
  router.post('/api/test-error-throw', h3.defineEventHandler(async event => {
    const posted = await h3.readBody(event);
    const message = event.path + ' ' + posted.bodyInput;
    const data = {code: 'invalid-arguments', message, hint: message};
    if (posted.framework) throw h3.createError({statusCode: 400, statusMessage: message, data});
    throw new Error(message);
  }));
  app.use(router);
  const dispatch = h3.toWebHandler(app);
  return {routes, async request({base, search = '', body, parts}, headers = {}) {
    let payload = body === undefined ? undefined : JSON.stringify(body);
    let contentType = 'application/json';
    if (parts) {
      const form = new globalThis.FormData();
      for (const part of parts) form.append(part.name, new globalThis.Blob([part.data]), part.filename);
      const encoded = new globalThis.Response(form);
      payload = Buffer.from(await encoded.arrayBuffer());
      contentType = encoded.headers.get('content-type');
    }
    const response = await dispatch(new globalThis.Request('http://localhost/api/' + base + search, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: {host: 'localhost', origin: 'http://localhost', ...(payload === undefined ? {} : {
        'content-type': contentType, 'content-length': String(Buffer.byteLength(payload))
      }), ...headers},
      body: payload
    }));
    return {status: response.status, body: await response.json()};
  }};
}

// Linux Node 24 with four workers on one CPU took 37.3 s. Double the rounded-up measurement.
it('runs all UI API routes and their registered error handling in-process', async () => {
  for (const key of ['PITBOX_ROOT', 'HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'NODE_OPTIONS']) vi.stubEnv(key, fixture.env[key]);
  vi.stubGlobal('defineNitroPlugin', plugin => plugin);
  const h3 = await import('../ui/node_modules/h3/dist/index.mjs');
  for (const key of ['defineEventHandler', 'createError', 'getQuery', 'getRequestHeader', 'readBody', 'readMultipartFormData', 'setResponseStatus']) vi.stubGlobal(key, h3[key]);
  const {routes, request} = await uiDispatcher();

  const localCopy = path.join(fixture.home, '.agents', 'skills', 'sample-skill');
  const sourceCopy = path.join(fixture.home, '.pi', 'agent', 'skills', 'candidate-skill');
  const otherCopy = path.join(fixture.home, '.agents', 'skills', 'candidate-skill');
  for (const folder of [localCopy, sourceCopy, otherCopy]) writeSkill(folder, path.basename(folder));
  fs.appendFileSync(path.join(otherCopy, 'SKILL.md'), '\nA second version.\n');
  fixture.run(['harness', 'audit']);
  fixture.apply(['pack', 'create', 'test-pack', '--members', 'sample-skill']);
  const queued = fixture.mcp([{method: 'tools/call', params: {name: 'lifecycle_request', arguments: {skill: 'sample-skill', action: 'sync', reason: 'Review ' + tokenUrl + ' with password="ui-success-canary", then check ' + encodeURIComponent(encodeURIComponent(privateRoot))}}}])[0];
  const requestId = JSON.parse(queued.result.content[0].text).request_id;
  const activationNames = ['activation-status-one', 'activation-status-two'];
  for (const name of activationNames) addDirectory(fixture, name);
  const activationId = fixture.apply(['activate', ...activationNames]).data.run_id;

  const route = (base, search = '', body, parts) => ({base, search, body, parts});
  const cases = {
    'actions/preview.post': route('actions/preview', '', {intent: {kind: 'editDescription', name: 'sample-skill', description: 'Updated description'}}),
    'actions/execute.post': route('actions/execute'),
    'actions/activation-status.get': route('actions/activation-status', '?id=' + activationId),
    'adoption/catalog.get': route('adoption/catalog'),
    'adoption/compare.get': route('adoption/compare'),
    'agents/probe.post': route('agents/probe', '', {}),
    'agents/setup.get': route('agents/setup'),
    'diff.get': route('diff', '?name=sample-skill&target=agents'),
    'doctor.get': route('doctor'),
    'duplicate-audit.get': route('duplicate-audit'),
    'harness-audit.get': route('harness-audit'),
    'ingest/upload.post': route('ingest/upload', '', undefined, [{name: 'file', filename: 'sample.zip', data: Buffer.from('synthetic')}]),
    'ingest.get': route('ingest'),
    'manage-state.get': route('manage-state', '?name=sample-skill'),
    'operations.get': route('operations'),
    'operations/cancel.post': route('operations/cancel', '', {id: '00000000-0000-4000-8000-000000000001'}),
    'packs.get': route('packs'),
    'packs/detail.get': route('packs/detail', '?name=test-pack'),
    'registry.get': route('registry'),
    'requests.get': route('requests'),
    'requests/detail.get': route('requests/detail', '?id=' + requestId),
    'search.get': route('search', '?q=sample'),
    'skill-detail.get': route('skill-detail', '?name=sample-skill'),
    'skill-file.get': route('skill-file', '?name=sample-skill&file=SKILL.md'),
    'skill-files.get': route('skill-files', '?name=sample-skill'),
    'trigger-audit.get': route('trigger-audit')
  };
  expect(Object.keys(cases).sort()).toEqual(routes.sort());
  const deniedUrl = '?input=' + encodeURIComponent(privateRoot) + '&token=' + encodeURIComponent(token);
  for (const [headers, code] of [[{host: 'example.test'}, 'local-access-only'], [{'sec-fetch-site': 'cross-site'}, 'same-origin-required'], [{origin: tokenUrl}, 'same-origin-required']]) {
    const response = await request({...cases['agents/probe.post'], search: deniedUrl}, headers);
    expect(response.status).toBe(403);
    expect(response.body).not.toHaveProperty('url');
    expect(response.body.data).toMatchObject({code, message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/)});
    expectPrivate(response.body);
  }
  const locatorFields = {
    'adoption/catalog.get': ['units[].sources[].path'],
    'diff.get': ['workspace.path', 'compared.path'],
    'adoption/compare.get': ['workspace.path', 'compared.path'],
    'harness-audit.get': ['skills[].realpaths[]', 'skills[].copies[].path', 'install_targets[].destination', 'storage_groups[].destination'],
    'manage-state.get': ['install_targets[].destination'],
    // Restore steps name the local paths the user runs them on (plan 0.1.1 statement 1).
    'actions/execute.post': ['data.restore[].origin', 'data.restore[].backup', 'data.restore[].command']
  };
  const verifySeed = (value, name, field = '') => {
    if (Array.isArray(value)) return value.forEach(entry => verifySeed(entry, name, field + '[]'));
    if (value && typeof value === 'object') return Object.entries(value).forEach(([key, entry]) => verifySeed(entry, name, field ? field + '.' + key : key));
    if (value == null) return;
    const label = name + ' ' + field;
    expect(value, label).toContain('[token redacted]');
    if (locatorFields[name]?.includes(field)) expect(value, label).toContain(privateRoot);
    else expectPrivate(value, label);
  };
  for (const [name, args] of Object.entries(cases)) {
    const {status, body} = await request(args, {'x-seed-output': '1'});
    if (name === 'operations/cancel.post') {
      expect(status).toBe(409);
      expect(body.data).toMatchObject({code: 'operation-not-running', hint: expect.stringMatching(/\S/)});
      expectPrivate(body, name);
      continue;
    }
    expect(status, name + ': ' + (body.statusMessage ?? '')).toBe(200);
    const {original: result, seeded} = body;
    expect(outputLeaves(seeded).some(leaf => leaf != null), name).toBe(true);
    verifySeed(seeded, name);
    expectPrivate(result, name);
    if (name === 'requests.get' || name === 'requests/detail.get') {
      expect(JSON.stringify(result)).toContain('Review ');
      expect.soft(JSON.stringify(result), name).not.toContain('ui-success-canary');
    }
    if (name === 'actions/preview.post') {
      cases['actions/execute.post'].body = {intent: args.body.intent, plan_ref: result.plan_ref};
    }
    if (name === 'adoption/catalog.get') {
      const copies = result.units.find(unit => unit.name === 'candidate-skill').sources;
      cases['adoption/compare.get'].search = '?sourceId=' + copies[0].source_id + '&baseId=' + copies[1].source_id;
    }
  }
  const relative = 'skills/inbox/meta/sample-skill';
  const live = path.join(fixture.root, relative);
  const backup = path.join(fixture.root, 'swap-test-backup');
  const marker = path.join(fixture.root, 'private/local/skill-swap.json');
  fs.mkdirSync(path.dirname(marker), {recursive: true});
  fs.writeFileSync(marker, JSON.stringify({state: 'swapping', destination: relative, started: Date.now()}));
  fs.renameSync(live, backup);
  try {
    expect(await request(cases['skill-detail.get'])).toMatchObject({
      status: 503,
      body: {data: {code: 'skill-swapping', message: 'Interrupted update. The next Pitbox write restores this Skill.'}}
    });
  } finally {
    fs.renameSync(backup, live);
    fs.rmSync(marker, {force: true});
  }
  const search = await request({base: 'search', search: '?q=' + encodeURIComponent(privateRoot)});
  expect(search).toMatchObject({status: 200, body: {query: privateRoot}});
  const fallback = {code: 'request-failed', message: 'Pitbox could not complete the request.', hint: 'Retry the request. If it still fails, run pitbox doctor.'};
  for (const framework of [false, true]) {
    const thrown = await request({base: 'test-error-throw', search: '?input=' + encodeURIComponent(tokenUrl), body: {framework, bodyInput: privateRoot}});
    expect(thrown).toMatchObject({status: framework ? 400 : 500, body: {data: fallback}});
    expect(thrown.body).not.toHaveProperty('url');
    expectPrivate(thrown.body);
  }
  const returnedError = await request({base: 'test-error-result', search: '?queryInput=request', body: {bodyInput: 'error'}});
  expect.soft(returnedError).toMatchObject({status: 422, body: {data: fallback}});
  expectPrivate(returnedError.body, 'Nitro beforeResponse');
  for (const word of ['failed', 'request', 'error']) {
    const result = await request({...cases['actions/preview.post'], search: '?input=' + word, body: {intent: {kind: 'sync', names: [word], targets: ['agents']}}});
    expect.soft(result.status).toBe(422);
    expect.soft(result.body.data.hint).toBe(fallback.hint);
    expect.soft(result.body.data.errors[0]).toMatchObject({code: 'tool-failed',
      message: 'No registered Skill matches name.', hint: expect.stringMatching(/\S/)});
    expect.soft(result.body.data.items[0]).toMatchObject({skill: word, status: 'failed'});
  }
  const shortInput = await request({...cases['actions/preview.post'], body: {intent: {kind: 'sync', names: ['x'], targets: ['agents']}}});
  expect(shortInput.status).toBe(422);
  expect(shortInput.body.data.items[0]).toMatchObject({skill: 'x', status: 'failed'});
  const diagnosticText = (body, skill = 'abc') => {
    const identities = new Set((body.data?.items || []).flatMap(item => [item, item.error]));
    return JSON.stringify(body, function (key, value) {
      return identities.has(this) && key === 'skill' && value === skill ? undefined : value;
    });
  };
  expect(diagnosticText(shortInput.body, 'x')).not.toMatch(/\bx\b/);
  const planted = { data: { items: [{ skill: 'abc', status: 'failed',
    error: { code: 'invalid-name', message: 'Rejected abc.', hint: 'Retry with a valid Skill.' } }] } };
  expect(diagnosticText(planted)).toMatch(/\babc\b/);
  const failures = {
    'actions/activation-status.get': [{search: '?id=' + encodeURIComponent(tokenUrl + ' ' + privateRoot)}, 400, 'could not read this activation receipt', 'invalid-arguments'],
    'actions/preview.post': [{body: {intent: {kind: 'sync', names: ['abc'], targets: ['agents']}}}, 422, 'CLI rejected'],
    'actions/execute.post': [{body: {intent: {kind: 'editDescription', name: 'sample-skill', description: 'Updated description'}, plan_ref: '0'.repeat(64)}}, 409, 'CLI rejected'],
    'adoption/catalog.get': [{search: '?input=abc'}, 400, fallback.message],
    'adoption/compare.get': [{search: '?sourceId=abc&baseId=abc'}, 400, fallback.message],
    'agents/probe.post': [{body: {input: 'abc'}}, 400, 'empty JSON object', 'agent-probe-invalid-body'],
    'diff.get': [{search: '?name=sample-skill&target=abc'}, 400, 'Choose a known target'],
    'harness-audit.get': [{search: '?name=abc%20def'}, 400, fallback.message],
    'ingest/upload.post': [{}, 409, 'Duplicate upload', 'duplicate-upload'],
    'manage-state.get': [{search: '?names=abc%20def'}, 400, fallback.message],
    'packs/detail.get': [{search: '?name=abc'}, 422, 'CLI rejected'],
    'requests/detail.get': [{search: '?id=abc'}, 422, 'CLI rejected'],
    'search.get': [{search: '?q=--abc'}, 400, fallback.message],
    'skill-detail.get': [{search: '?name=abc'}, 404, fallback.message],
    'skill-file.get': [{search: '?name=sample-skill&file=absent.md'}, 422, 'CLI rejected'],
    'skill-files.get': [{search: '?name=abc'}, 422, 'CLI rejected']
  };
  const unsupportedProbe = await request(cases['agents/probe.post'], {'content-type': 'multipart/form-data'});
  expect(unsupportedProbe).toMatchObject({status: 415, body: {error: {
    code: 'agent-probe-content-type', message: 'The probe requires JSON.', hint: expect.stringMatching(/\S/)
  }}});
  for (const [name, [override, status, message, code = 'request-failed']] of Object.entries(failures)) {
    const response = await request({...cases[name], ...override});
    expect.soft(response.status, name).toBe(status);
    expect.soft(JSON.stringify(response.body), name).toContain(message);
    const c7 = name === 'agents/probe.post' ? response.body.error : response.body.data;
    expect.soft(c7, name).toMatchObject({code, message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/)});
    expect.soft(response.body, name).not.toHaveProperty('url');
    const body = name === 'actions/preview.post' ? diagnosticText(response.body) : JSON.stringify(response.body);
    expect.soft(body, name).not.toMatch(/\babc\b|absent\.md|sample\.zip/);
    expectPrivate(response.body, name);
    if (name === 'actions/preview.post') {
      expect.soft(response.body.data?.items?.[0]).toMatchObject({skill: 'abc', status: 'failed'});
    }
  }

  vi.stubGlobal('shallowRef', value => ({value}));
  vi.stubGlobal('useToast', () => ({add: () => {}}));
  const submissions = [];
  vi.stubGlobal('$fetch', async (url, options) => {
    submissions.push(options.body);
    const result = await request({base: url.slice('/api/'.length), body: options.body});
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    return result.body;
  });
  const {useActionPlan} = await import('../ui/app/composables/useActionPlan.ts');
  const client = useActionPlan();
  const localLocator = 'Q:/Private-Fixture/round3';
  const credential = 'round3-credential';
  const intent = {kind: 'editDescription', name: 'sample-skill', description: 'See https://user:' + credential + '@example.test/ and ' + localLocator};
  expect(await client.preview(intent)).toBe(true);
  expect(client.plan.value.blocked).toBe(false);
  expect(JSON.stringify(client.plan.value)).not.toContain(localLocator);
  expect(JSON.stringify(client.plan.value)).not.toContain(credential);
  const plan_ref = client.plan.value.plan_ref;
  const stale = await request({base: 'actions/execute', body: {intent: {...intent, description: intent.description + ' Changed.'}, plan_ref}});
  expect(stale).toMatchObject({status: 409, body: {data: {
    message: expect.stringContaining('refresh and preview again'),
    errors: [{code: 'plan-stale', message: 'The reviewed changes are out of date.', hint: 'Review the changes again before applying them.'}]
  }}});
  await client.execute();
  expect(client.phase.value).toBe('finished');
  expect(submissions[1]).toEqual({intent, plan_ref});
  const saved = fs.readFileSync(path.join(fixture.root, 'skills/inbox/meta/sample-skill/SKILL.md'), 'utf8');
  expect(saved).toContain(localLocator);
  expect(saved).toContain(credential);
}, 2 * 38_000);
