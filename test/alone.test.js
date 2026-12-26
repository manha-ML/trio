// Auto mode works from the task to the merge without a question, and /btw answers on the side without disturbing anyone.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULTS, make } from './helpers/shop.js';
import { j } from './helpers/fake-team.js';
const { submit } = await import('../dist/ui/commands.js');
const { Gate } = await import('../dist/core/gate.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cfg = structuredClone(DEFAULTS);

test('auto mode plans, builds and commits without one question when you asked for the commit, and /undo takes it back', async () => {
  const t = await make({}, { Undo: 'y' }, { mode: 'auto', cfg }); t.team.onItsOwn = true;
  await t.team.start(() => t.team.team('Build a shop and commit it')); assert.deepEqual(t.host.asked, []); assert.equal(t.team.run.status, 'merged', t.text()); assert.ok(existsSync(join(t.repo.dir, 'src', 'cart.js')));
  assert.match(t.text(), /everyone agrees, so the team starts now/); assert.match(t.text(), /You asked for it, so trio commits it to "main" now/); assert.match(t.text(), /Nothing was pushed/);
  await t.team.start(() => t.team.undo()); assert.ok(!existsSync(join(t.repo.dir, 'src', 'cart.js')));
});
test('auto mode still asks when someone disagrees with the plan, or something serious is open', async () => {
  const no = await make({ 'gpt:sign-off': () => j({ agree: false, blocking: 'wrong database', bids: [] }) }, { 'Build this': 'k' }, { mode: 'auto', cfg }); no.team.onItsOwn = true;
  await no.team.start(() => no.team.team('Build a shop')); assert.ok(no.host.asked.some((q) => q.startsWith('Build this?'))); assert.equal(no.team.run.status, 'planned');
  const open = await make({ 'final review': () => j({ verdict: 'changes', summary: 'bad', issues: [{ severity: 'critical', file: 'src/pay.js', text: 'pays twice' }] }), 'joint fix': () => j({ status: 'done', summary: 'tried', verified: [], left_out: [], question: null }) }, { 'to this branch': 'n' }, { mode: 'auto', cfg }); open.team.onItsOwn = true;
  await open.team.start(() => open.team.team('Build a shop and commit and push')); assert.ok(open.host.asked.some((q) => q.includes('to this branch')), open.text()); assert.ok(!existsSync(join(open.repo.dir, 'src', 'cart.js')));
});
test('the careful modes and "trio run" still ask before building and merging', async () => {
  for (const [mode, own] of [['edits', true], ['auto', false]]) { const t = await make({}, { 'to this branch': 'n' }, { mode, cfg }); t.team.onItsOwn = own; await t.team.start(() => t.team.team('Build a shop')); for (const q of ['Build this?', 'to this branch']) assert.ok(t.host.asked.some((x) => x.includes(q)), `${mode}: ${q}`); }
});

test('/btw answers while the team works: read-only, on its own, and out of the shared chat', async () => {
  let free; const gate = new Promise((ok) => { free = ok; }), shown = [], saved = [], notes = [];
  const t = await make({ btw: (v, o) => ({ text: `${v} says: whole rupees` }), T1: async () => { await gate; } }, {}, { mode: 'auto', cfg }); t.team.onItsOwn = true;
  t.team.memory = { since: () => 'You: use rupees', length: 3 }; t.team.on('event', (e) => { if (e.t === 'msg') saved.push(e); });
  const c = { team: t.team, store: { add: (e, save) => shown.push([e, save]) }, note: (l, x) => notes.push(x), say() {} };
  const run = t.team.start(() => t.team.team('Build a shop and commit it')); for (let i = 0; i < 200 && !t.log.some((x) => x.label === 'T1'); i++) await wait(20);
  await submit(c, '/btw what are prices in?'); assert.equal(t.team.busy, true, 'the team goes on'); assert.deepEqual(t.team.run.notes, [], 'it is no note for the team');
  assert.equal(shown[0][0].text, 'claude says: whole rupees'); assert.equal(shown[0][0].role, 'btw'); assert.equal(shown[0][1], false, 'not saved in the chat'); assert.ok(!saved.some((e) => /whole rupees/.test(e.text)));
  const asked = t.log.find((x) => x.label === 'btw'); assert.equal(asked.access, 'read'); assert.equal(asked.session, undefined); assert.match(asked.prompt, /what are prices in\?/); assert.match(asked.prompt, /Build a shop[\s\S]*T1 Shared types/); assert.match(asked.prompt, /use rupees/);
  await submit(c, '/btw @gpt and tax?'); assert.equal(shown[1][0].who, 'gpt'); await submit(c, '/btw'); assert.match(notes.at(-1), /Example: \/btw/);
  t.team.auth.gemini = { installed: true, signedIn: false, subscription: false }; await submit(c, '/btw @gemini hi'); assert.match(notes.at(-1), /Gemini is signed out/);
  free(); await run; assert.equal(t.team.run.status, 'merged', 'the run was not disturbed');
});
test('/btw also works before anything else, leaves out keys, never raises a question, and stays small', async () => {
  let free; const hold = new Promise((ok) => { free = ok; }), t = await make({ btw: async () => { await hold; return { text: 'ok' }; } }, {}, { cfg });
  const key = ['sk', 'ant', 'b'.repeat(40)].join('-'), open = [1, 2, 3].map(() => t.team.btw(`what is ${key}?`)); await assert.rejects(t.team.btw('one more'), /Three side questions/); free(); await Promise.all(open); assert.ok(!t.log.some((x) => x.prompt.includes(key)));
  assert.equal((await t.team.btw('again')).text, 'ok', 'free again');
  const asked = [], g = new Gate('ask', { approve: async (r) => { asked.push(r); return { allow: true }; } }); assert.equal((await g.request({ vendor: 'claude', label: 'btw', access: 'read', cwd: t.repo.dir, kind: 'read', title: 'Read .env', paths: ['.env'] })).allow, false); assert.equal(asked.length, 0);
});
