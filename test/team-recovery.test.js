import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FakeAgent, ScriptHost, j } from './helpers/fake-team.js';
import { DEFAULTS, LimitError, PLAN, Team, V, brain, make } from './helpers/shop.js';

test('plan limit in the middle of a task hands it to another AI, and the reviewer still differs', async () => {
  const t = await make({ 'gpt:T1': () => { throw new LimitError('usage limit reached', Date.now() + 3600_000); } }, { 'Bring the result': 'm' });
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'merged', t.text());
  const s = t.team.run.tasks[0]; assert.notEqual(s.owner, 'gpt'); assert.notEqual(s.owner, s.reviewer); assert.notEqual(s.reviewer, 'gpt');
  assert.ok(!t.team.available().includes('gpt'));
});

test('two tasks in the same file: conflict is found and resolved, both changes survive', async () => {
  const plan = { ...PLAN, tasks: PLAN.tasks.map((x) => (x.id === 'T1' ? x : { ...x, files: [`src/${x.id}-says-other-file.js`] })) };
  const t = await make({
    plan: () => j(plan),
    T1: (v, o) => { writeFileSync(join(o.cwd, 'src/types.js'), 'a\n'); return j({ status: 'done', summary: 'x' }); },
    T2: (v, o) => { const f = join(o.cwd, 'src/types.js'); writeFileSync(f, readFileSync(f, 'utf8').includes('<<<<') ? 'a\nT2\nT3\n' : 'a\nT2\n'); return j({ status: 'done', summary: 'x' }); },
    T3: async (v, o) => { const f = join(o.cwd, 'src/types.js'); writeFileSync(f, readFileSync(f, 'utf8').includes('<<<<') ? 'a\nT2\nT3\n' : 'a\nT3\n'); return j({ status: 'done', summary: 'x' }); },
  }, { 'Bring the result': 'm' });
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'merged', t.text());
  assert.equal(readFileSync(join(t.repo.dir, 'src/types.js'), 'utf8'), 'a\nT2\nT3\n');
  assert.match(t.text(), /touches the same lines/);
});

test('reviewer that edits files is undone; a stuck worker gets help; a task nobody can finish is left out', async () => {
  let asked = false;
  const t = await make({
    'reviews T1': (v, o) => { appendFileSync(join(o.cwd, 'src/types.js'), 'SNEAKY'); writeFileSync(join(o.cwd, 'new.txt'), 'x'); return undefined; },
    T2: () => (asked ? undefined : ((asked = true), j({ status: 'blocked', summary: '', question: 'Which currency?' }))),
    'helps T2': () => 'Use INR.',
    'reviews T3': () => j({ verdict: 'changes', summary: 'no', issues: [{ severity: 'blocker', file: 'a', text: 'never good' }] }),
  }, { 'Bring the result': 'm', 'still not accepted': 's' });
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'merged', t.text());
  assert.ok(!readFileSync(join(t.repo.dir, 'src/types.js'), 'utf8').includes('SNEAKY')); assert.ok(!existsSync(join(t.repo.dir, 'new.txt')));
  assert.match(t.log.filter((x) => x.label === 'T2')[1].prompt, /Use INR/);
  assert.equal(t.team.run.tasks[2].status, 'failed'); assert.ok(!existsSync(join(t.repo.dir, 'src/pay.js')));
  assert.ok(new Set(t.log.filter((x) => x.label === 'T3').map((x) => x.vendor)).size === 2, 'a second AI should have tried');
});

test('stop in the middle, restart the app, resume: finished work is kept', async () => {
  let stopOnce = true, team;
  const over = { T2: () => { if (stopOnce) { stopOnce = false; team.stop(); } return undefined; } };
  const t = await make(over, { 'Bring the result': 'm' }); team = t.team;
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'building', t.text()); assert.equal(t.team.run.tasks[0].status, 'merged');
  const log2 = [], host2 = new ScriptHost({ 'Bring the result': 'm' });
  const t2 = new Team(structuredClone(DEFAULTS), t.repo.dir, host2, 'auto', () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, brain(), log2)])));
  await t2.refreshAuth(); await t2.start(() => t2.resume());
  assert.equal(t2.run.status, 'merged'); assert.ok(!log2.some((x) => x.label === 'T1' || x.label === 'idea'), 'finished steps ran again');
  for (const f of ['types', 'cart', 'pay']) assert.ok(existsSync(join(t.repo.dir, 'src', `${f}.js`)));
});
