import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {expect, it} from 'vitest';
import {createScaleFixture} from './fixtures/scale.mjs';
import {startUi, stopTree, uiOrigin} from './fixtures/scale-ui.mjs';

function postAction(origin, action, body, kind) {
  return fetch(`${origin}/api/actions/${action}`, {
    method: 'POST', headers: {origin, 'content-type': 'application/json', accept: 'application/json', ...(kind ? {'x-pitbox-action': kind} : {})}, body
  });
}

// The root CLI suite also runs in checkouts without UI dependencies.
const requireUi = process.env.npm_lifecycle_event === 'test:repro:scale';
const builtUi = fs.existsSync(new URL('../ui/.output/server/index.mjs', import.meta.url));
if (!builtUi && !requireUi) console.warn('Built UI missing. Build it, then run npm run test:repro:scale to verify #9.');
it.skipIf(!builtUi && !requireUi)('#9 previews and executes a 320-Skill Inbox selection through the UI', async () => {
  const fixture = createScaleFixture();
  const intent = {kind: 'activateBatch', names: fixture.inbox};
  expect(fixture.inbox).toHaveLength(320);
  let running;
  try {
    running = startUi(fixture.env, fixture.root);
    const origin = await uiOrigin(running);
    // Whitespace keeps the intent valid while taking the request over the JSON size limit.
    const oversized = await postAction(origin, 'preview', JSON.stringify({intent}) + ' '.repeat(2 * 1024 * 1024), intent.kind);
    const diagnostic = await oversized.json();
    expect(oversized.status).toBe(413);
    expect(diagnostic.statusMessage).toMatch(/size limit/i);
    expect(diagnostic.data).toMatchObject({
      code: 'request-too-large',
      hint: 'Select fewer Skills, or use "Activate all clean Inbox Skills" in the grouped Inbox view.'
    });

    const oversizedEdit = await postAction(origin, 'preview',
      JSON.stringify({intent: {kind: 'editLabels', labels: {}}}) + ' '.repeat(2 * 1024 * 1024), 'editLabels');
    expect(oversizedEdit.status).toBe(413);
    expect((await oversizedEdit.json()).data).toMatchObject({code: 'request-too-large', hint: 'Send a smaller request.'});

    const preview = await postAction(origin, 'preview', JSON.stringify({intent}));
    const plan = await preview.json();
    expect(JSON.stringify(plan)).not.toContain('Invalid action intent');
    expect(preview.status, JSON.stringify(plan)).toBe(200);
    expect(plan.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    expect(plan.plan.filter(row => row.type === 'activate')).toHaveLength(310);
    expect(plan.items.map(item => item.skill)).toEqual(fixture.inbox.slice(-10));
    expect(plan.items.every(item => item.status === 'skipped' && item.error.code === 'scan-high')).toBe(true);
    const execution = await postAction(origin, 'execute', JSON.stringify({intent, plan_ref: plan.plan_ref}));
    let receipt = await execution.json();
    expect([200, 202], JSON.stringify(receipt)).toContain(execution.status);
    const id = receipt.data.run_id;
    const deadline = Date.now() + 300000;
    while (receipt.data.pending && Date.now() < deadline) {
      await delay(500);
      const status = await fetch(origin + '/api/actions/activation-status?id=' + encodeURIComponent(id));
      expect(status.status).toBe(200);
      receipt = await status.json();
    }
    expect(receipt.data.pending).not.toBe(true);
    expect(receipt.data.run_id).toBe(id);
    expect(fs.readdirSync(path.join(fixture.root, 'private/local/sync-runs'))).toEqual([id + '.json']);
    const operations = path.join(fixture.root, 'private/local/operations');
    const {latest} = JSON.parse(fs.readFileSync(path.join(operations, 'index.json'), 'utf8'));
    expect(fs.readdirSync(operations).sort()).toEqual([latest + '.json', 'index.json'].sort());
    expect(JSON.parse(fs.readFileSync(path.join(operations, latest + '.json'), 'utf8'))).toMatchObject({
      kind: 'activate', total: 310, receipt: id
    });
    expect(receipt.data.items.map(item => item.skill)).toEqual(fixture.inbox);
    expect(receipt.data.items.filter(item => item.status === 'succeeded')).toHaveLength(310);
    expect(receipt.data.items.filter(item => item.error?.code === 'scan-high')).toEqual(plan.items);
    expect(receipt.errors).toEqual([]);
    expect(receipt.data.note).toContain('findable by connected agents');
    expect(receipt.suggestions).toEqual([]);
    expect(receipt.data).not.toHaveProperty('next');
    // Re-stage one clean Skill to check that the whole-Inbox route applies a mixed review.
    const [clean] = fixture.inbox;
    const staged = path.join(fixture.root, 'skills/inbox/meta', clean);
    fs.renameSync(path.join(fixture.root, 'skills/active/meta', clean), staged);
    const manifest = path.join(staged, 'skill.yaml');
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('lifecycle: active', 'lifecycle: inbox'));
    const allIntent = {kind: 'activateBatch', inbox: 'all'};
    const all = await postAction(origin, 'preview', JSON.stringify({intent: allIntent}));
    const remaining = await all.json();
    expect(all.status, JSON.stringify(remaining)).toBe(200);
    expect(remaining.activation).toEqual({eligible: 1, blocked: 10});
    expect(remaining.items).toHaveLength(10);
    const cleanExecute = await postAction(origin, 'execute', JSON.stringify({intent: allIntent, plan_ref: remaining.plan_ref}));
    let cleanReceipt = await cleanExecute.json();
    expect([200, 202], JSON.stringify(cleanReceipt)).toContain(cleanExecute.status);
    const cleanId = cleanReceipt.data.run_id;
    while (cleanReceipt.data.pending && Date.now() < deadline) {
      await delay(500);
      const status = await fetch(origin + '/api/actions/activation-status?id=' + encodeURIComponent(cleanId));
      expect(status.status).toBe(200);
      cleanReceipt = await status.json();
    }
    expect(cleanReceipt.data.items).toEqual([
      {skill: clean, status: 'succeeded'},
      ...remaining.items
    ]);
    expect(cleanReceipt.errors).toEqual([]);
    expect(cleanReceipt.data.note).toContain('findable by connected agents');
    expect(cleanReceipt.suggestions).toContainEqual(expect.objectContaining({
      type: 'sync-preview', target: clean
    }));
    expect(cleanReceipt.data).not.toHaveProperty('next');
  } finally {
    if (running) await stopTree(running);
    fixture.cleanup();
  }
}, 420000);
