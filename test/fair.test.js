// Nobody is favoured: not the manager, not the first in a list, not a big model name. And each AI picks its best model for a task.
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULTS, HOME, PLAN, V, make } from './helpers/shop.js';
import { j } from './helpers/fake-team.js';
const { allocate, ranked } = await import('../dist/engine/allocate.js');
const { Scores } = await import('../dist/core/scores.js');
const cfg = (o = {}) => ({ ...structuredClone(DEFAULTS), ...o });
const fresh = () => { for (const f of ['scores.json', 'scores-models.json']) rmSync(join(HOME, f), { force: true }); return new Scores(); };
const LIST = [{ id: 'default', name: 'Default', note: 'Big 2 · everyday', efforts: ['low', 'high'], isDefault: true }, { id: 'big', name: 'Big 2', note: 'For the hardest work', efforts: ['low', 'high', 'max'] }, { id: 'small', name: 'Small 2', note: 'Fast, for simple work', efforts: ['low', 'high'] }];
const models = (t, list = LIST) => { for (const v of V) t.team.agents[v].models = async () => list; };
const bids = (over) => ({ 'sign-off': (v) => j({ agree: true, blocking: null, bids: PLAN.tasks.map((x) => ({ task: x.id, confidence: { T1: 'gpt', T2: 'claude', T3: 'gemini' }[x.id] === v ? 5 : 2, ...over(v, x.id) })) }) });

test('on a tie no AI is ahead because of its place in the list', () => {
  const s = fresh(), first = { claude: 0, gpt: 0, gemini: 0 }; for (let i = 0; i < 600; i++) first[ranked(V, 'backend', s, `task number ${i}`)[0]]++;
  for (const v of V) assert.ok(first[v] > 140 && first[v] < 260, `${v} comes first in ${first[v]} of 600 ties`);
  for (const order of [['gemini', 'claude', 'gpt'], ['gpt', 'gemini', 'claude']]) assert.deepEqual(ranked(order, 'x', s, 'same work'), ranked(V, 'x', s, 'same work'), 'the order they stand in does not count');
  const one = (title) => allocate([{ ...PLAN.tasks[0], title }], {}, V, s)[0].owner; assert.equal(new Set(Array.from({ length: 40 }, (_, i) => one(`job ${i}`))).size, 3, 'also for one task without bids, as in /solo');
  for (let i = 0; i < 4; i++) s.add('gemini', 'backend', { firstPass: true, rework: 0, failed: false }); assert.equal(ranked(V, 'backend', s, 'any')[0], 'gemini', 'real results decide'); fresh();
});
test('who manages or advises makes no difference to what the formula proposes', async () => {
  const seen = []; for (const m of V) { fresh(); const t = await make(bids(() => ({})), { 'Build this': 'k' }, { mode: 'edits', cfg: cfg({ manager: { vendor: m }, advisor: { vendor: V[(V.indexOf(m) + 1) % 3] } }) }); await t.team.start(() => t.team.team('Build a shop')); seen.push(t.team.run.tasks.map((x) => `${x.id} ${x.owner} ${x.reviewer}`).join()); }
  assert.equal(new Set(seen).size, 1, seen.join('\n'));
});
test('when you leave the model open, each AI names its best one for every task, from its live list', async () => {
  fresh(); const pick = { T1: ['small', 'low'], T2: ['Big 2', 'max'], T3: ['made-up-9', 'high'] };
  const t = await make(bids((v, id) => ({ model: pick[id][0], effort: pick[id][1] })), {}, { mode: 'auto', cfg: cfg() }); models(t); await t.team.start(() => t.team.team('Build a shop'));
  const ran = Object.fromEntries(['T1', 'T2', 'T3'].map((id) => { const x = t.log.find((y) => y.label === id); return [id, [x.model, x.effort]]; })); const own = cfg().members.gemini.effort;
  assert.deepEqual(ran, { T1: ['small', cfg().members.gpt.effort ?? 'low'], T2: ['big', cfg().members.claude.effort ?? 'max'], T3: [undefined, own] }, 'a name that is not in the list is not used');
  const asked = t.log.find((x) => x.label === 'sign-off').prompt; assert.match(asked, /- big: Big 2\. For the hardest work Efforts: low, high, max\./); assert.match(asked, /not by habit/); assert.doesNotMatch(asked, /- default/); assert.match(t.text(), /GPT Small 2[^\n]* builds/);
  const kept = JSON.parse(readFileSync(join(HOME, 'scores-models.json'), 'utf8')); assert.equal(kept.gpt['Small 2'].tasks, 1); assert.equal(kept.gemini['Big 2'].tasks, 1, 'the usual one is counted under its real name');
  const again = await make(bids(() => ({})), { 'Build this': 'k' }, { mode: 'edits', cfg: cfg() }); models(again); await again.team.start(() => again.team.team('More')); assert.match(again.log.find((x) => x.label === 'sign-off' && x.vendor === 'gpt').prompt, /- small: Small 2\..*Here: 1 of 1 accepted on the first review/);
});
test('a model you set always wins, and one that fails is replaced by the usual one', async () => {
  fresh(); const c = cfg(); c.members.gpt = { ...c.members.gpt, model: 'big' }; let n = 0;
  const t = await make({ ...bids(() => ({ model: 'small', effort: 'low' })), 'claude:T2': () => { if (!n++) throw new Error('this model is not in your plan'); } }, {}, { mode: 'auto', cfg: c }); models(t); await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.log.find((x) => x.label === 'T1').model, 'big'); assert.doesNotMatch(t.log.find((x) => x.label === 'sign-off' && x.vendor === 'gpt').prompt, /Your models today/); assert.deepEqual(t.log.filter((x) => x.label === 'T2').map((x) => x.model), ['small', undefined]); assert.equal(t.team.run.tasks[1].status, 'merged');
});
