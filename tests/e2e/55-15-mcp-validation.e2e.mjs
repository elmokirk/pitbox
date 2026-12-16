import fs from 'node:fs';
import path from 'node:path';
import {expect, it} from 'vitest';
import {acquireLock} from '../../scripts/lib/concurrency.mjs';
import {startOperation, trackOperation} from '../../scripts/lib/operations.mjs';
import {isolatedCli} from '../fixtures/isolated-cli.mjs';
import {createWorkspaceFixture} from '../fixtures/workspace.mjs';
import {recordReviewed} from '../fixtures/reviewed.mjs';

const request = (name, args) => ({method:'tools/call', params:{name, arguments:args}});
const payload = reply => JSON.parse(reply.result.content[0].text);
const guidance = {message:expect.stringMatching(/\S/), hint:expect.stringMatching(/\S/)};
const auditHint = 'Ask the owner to run `pitbox harness audit --json`, or run it if you have shell access.';

function checkCalls(f, calls, prefix = []) {
  const replies = f.mcp([...prefix, ...calls.flatMap(([call, badArgs]) =>
    [request(call.params.name, badArgs), call])]);
  const results = calls.map(([, , field, expected], index) => {
    const [invalid, valid] = replies.slice(prefix.length + index * 2, prefix.length + index * 2 + 2);
    expect(invalid.result.isError).toBe(true);
    expect(payload(invalid)).toMatchObject({
      code:'invalid-arguments', message:expect.stringContaining(field), hint:guidance.hint
    });
    expect(valid.result.isError).toBeUndefined();
    const result = payload(valid);
    expect(result).toMatchObject(expected);
    return result;
  });
  return {listed:replies[0]?.result.tools, results};
}

it('validates all eight stdio tools while a tracked writer holds the workspace lock', async () => {
  const f = isolatedCli();
  try {
    const root = f.env.PITBOX_ROOT = createWorkspaceFixture(f.base);
    recordReviewed(root);
    delete f.env.PITBOX_PROJECT;
    const [missingAudit] = f.mcp([request('drift_report', {})]);
    expect(missingAudit.result.isError).toBe(true);
    expect(payload(missingAudit)).toMatchObject({
      code:'harness-audit-missing', message:'No harness audit snapshot is available.',
      hint:auditHint
    });
    const auditFile = path.join(root, 'registry/harness-audit.json');
    fs.mkdirSync(auditFile);
    const [unreadableAudit] = f.mcp([request('drift_report', {})]);
    expect(unreadableAudit.result.isError).toBe(true);
    expect(payload(unreadableAudit)).toMatchObject({
      code:'workspace-io-error', message:'Pitbox could not access workspace location registry/harness-audit.json.',
      hint:expect.stringContaining('permissions')
    });
    fs.rmdirSync(auditFile);
    fs.writeFileSync(auditFile, JSON.stringify({install_targets:[{id:'outdated-agent'}]}));
    const [oldAudit] = f.mcp([request('drift_report', {})]);
    expect(oldAudit.result.isError).toBe(true);
    expect(payload(oldAudit)).toMatchObject({
      code:'harness-audit-incompatible', message:'The harness audit snapshot uses an older list of agents.', hint:auditHint
    });
    f.run(['harness', 'audit']);
    const audit = JSON.parse(fs.readFileSync(auditFile, 'utf8'));
    audit.legacy_hints = [{id:'fixture-legacy'}];
    fs.writeFileSync(auditFile, JSON.stringify(audit));
    const [idle] = f.mcp([request('registry_status', {})]);
    expect(payload(idle)).toMatchObject({stale:false});
    expect(payload(idle)).not.toHaveProperty('hint');
    const lockFile = path.join(root, 'private/local/ui-actions.lock');
    fs.mkdirSync(path.dirname(lockFile), {recursive:true});
    const lock = acquireLock(lockFile);
    try {
      await trackOperation(() => {
        startOperation(root, 'update --all', 'Update Skills', 2, {}, lock);
        const draft = {name:'fixture-draft', description:'Fixture draft', agent:'fixture-agent',
          files:[{path:'SKILL.md', content:'---\nname: fixture-draft\ndescription: Fixture draft\n---\n# Draft\n'}]};
        const calls = [
          [request('registry_status', {}), {name:42}, 'arguments.name',
            {notice:{code:'workspace-busy', ...guidance}, skills:expect.any(Array)}],
          [request('registry_search', {query:'sample-skill', k:1}), {}, 'arguments.query',
            {ok:true, data:{results:[{name:'sample-skill'}], operation_running:true}}],
          [request('skill_detail', {name:'sample-skill'}), {name:'x'.repeat(101)}, '100 characters',
            {name:'sample-skill', stale:false}],
          [request('drift_report', {}), {refresh:true}, 'unsupported field',
            {skills:expect.any(Array), stale:true, snapshot_age:expect.any(Number),
              legacy_hints:[{id:'fixture-legacy', hint:expect.stringContaining('review the legacy installation')}]}],
          [request('pack_list', {}), {name:'sample-pack'}, 'unsupported field',
            {ok:true, data:{packs:[], operation_running:true}}],
          [request('lifecycle_request', {skill:'sample-skill', action:'sync'}),
            {skill:'sample-skill', action:'install'}, 'arguments.action', {queued:true}],
          [request('propose_skill', draft), {...draft, files:[...draft.files, {path:'../outside.md', content:'Unsafe'}]},
            'files[1].path', {queued:true}]
        ];
        const {listed, results} = checkCalls(f, calls, [{method:'tools/list'}]);
        const requestId = results[5].request_id;
        const status = request('request_status', {id:requestId});
        const expectedNames = [...calls.map(([call]) => call.params.name), status.params.name];
        expect(listed.map(tool => tool.name).sort()).toEqual(expectedNames.sort());
        expect(results[0]).not.toHaveProperty('code');
        expect(results[0]).not.toHaveProperty('hint');
        expect(results[0]).toMatchObject({operation_running:true, stale:true,
          snapshot_age:expect.any(Number), current_operation:{done:0, total:2},
          notice:{hint:'Call registry_status to follow it.'}});
        checkCalls(f, [[status, {id:'x'.repeat(129)}, '128 characters',
          {id:requestId, status:'pending', completed:false}]]);
        expect(fs.readdirSync(path.join(root, 'registry/_requests')).sort()).toEqual(
          [requestId, results[6].request_id].map(id => id+'.json').sort());

        const allCalls = [...calls.map(([call]) => call), status];

        const project = f.env.PITBOX_PROJECT = path.join(f.base, 'disabled');
        fs.mkdirSync(path.join(project, '.pitbox'), {recursive:true});
        fs.writeFileSync(path.join(project, '.pitbox/settings.json'),
          JSON.stringify({schema_version:1, preferences:{integration:{enabled:false}}}));
        for (const reply of f.mcp(allCalls)) {
          expect(reply.result.isError).toBe(true);
          expect(payload(reply)).toMatchObject({code:'PITBOX_DISABLED_IN_PROJECT', source:'project', ...guidance});
        }
      })();
    } finally {
      lock.release();
    }
  } finally {
    f.cleanup();
  }
});
