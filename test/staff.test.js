// The last step before building: the manager decides which AI and which of its models does each task, with the advisor's advice.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { j } from './helpers/fake-team.js';
import { DEFAULTS, V, make } from './helpers/shop.js';

const LIST = { claude: ['deep', 'quick'], gpt: ['star', 'spark'], gemini: ['neo', 'lite'] };
const models = (t) => { for (const v of V) t.team.agents[v].models = async () => LIST[v].map((id) => ({ id, name: `${id[0].toUpperCase()}${id.slice(1)} 9`, note: id === LIST[v][0] ? 'For the hardest work' : 'Fast, for simple work', efforts: ['low', 'high'] })); };
const staff = (...rows) => j({ tasks: rows.map(([task, who, model = '', effort = '', why = 'fits']) => ({ task, who, model, effort, why })) });
const MINE = staff(['T1', 'gemini', 'lite', 'low', 'small and simple'], ['T2', 'gpt', 'Star 9', 'high', 'the hard part'], ['T3', 'gpt', 'spark', 'low', 'routine']);
const ran = (t) => Object.fromEntries(['T1', 'T2', 'T3'].map((id) => { const x = t.log.find((y) => y.label === id); return [id, `${x.vendor} ${x.model} ${x.effort}`]; }));

test('the manager decides who builds what and with which model, after hearing the advisor, right before building', async () => {
  const t = await make({ 'who should build': () => staff(['T1', 'claude', 'quick', 'low', 'tiny'], ['T2', 'claude', 'deep', 'high'], ['T3', 'gemini', 'neo']), 'who builds': () => MINE }); models(t); await t.team.start(() => t.team.team('Build a shop'));
  assert.deepEqual(ran(t), { T1: 'gemini lite low', T2: 'gpt star high', T3: 'gpt spark low' }, t.text()); assert.equal(t.team.run.status, 'merged'); for (const s of t.team.run.tasks) assert.notEqual(s.reviewer, s.owner);
  const order = t.log.map((x) => x.label), at = (l) => order.indexOf(l); assert.ok(order.lastIndexOf('sign-off') < at('who should build') && at('who should build') < at('who builds') && at('who builds') < at('T1'));
  const adv = t.log[at('who should build')], boss = t.log[at('who builds')]; assert.equal(adv.vendor, 'gpt'); assert.equal(boss.vendor, 'claude'); assert.equal(boss.access, 'read');
  assert.match(boss.prompt, /Your advisor recommends:\n- T1: Claude Quick 9 · low\. tiny/); assert.match(boss.prompt, /### gemini\nResults here: no finished tasks yet\nModels:\n- neo: Neo 9\. For the hardest work Efforts: low, high\./); assert.match(boss.prompt, /- T1: claude 2\/5 \| gpt 5\/5/); assert.match(boss.prompt, /What a formula proposes[\s\S]*- T1: gpt\n- T2: claude\n- T3: gemini/); assert.match(boss.prompt, /You are one of these AIs yourself[\s\S]*Never go by the company/);
  assert.match(t.text(), /T2 \[M\] Cart[^\n]*\n +GPT Star 9 · high builds, \w+ reviews\. the hard part/, 'you see it in the plan');
});

test('a model you set yourself stays, also when the manager names another one', async () => {
  const cfg = { members: { ...structuredClone(DEFAULTS.members), gpt: { enabled: true, model: 'star', effort: 'low' } } };
  const t = await make({ 'who builds': () => MINE }, {}, { cfg }); models(t); await t.team.start(() => t.team.team('Build a shop')); assert.deepEqual(ran(t), { T1: 'gemini lite low', T2: 'gpt star low', T3: 'gpt star low' }, t.text());
  assert.match(t.log.find((x) => x.label === 'who builds').prompt, /### gpt\nResults here: [^\n]*\nThe user has set its model: /);
});

test('an AI or a model that does not exist is sent back once with the real list, and without any answer the formula counts', async () => {
  let n = 0; const t = await make({ 'who builds': () => (n++ ? MINE : staff(['T1', 'gemini', 'neo-99'], ['T2', 'mistral'])) }); models(t); await t.team.start(() => t.team.team('Build a shop')); assert.equal(n, 2); assert.equal(ran(t).T1, 'gemini lite low');
  const back = t.log.filter((x) => x.label === 'who builds')[1].prompt; assert.match(back, /T1: gemini has no model "neo-99"\. Choose from: neo, lite/); assert.match(back, /T2: "mistral" cannot work now\. Choose from: claude, gpt, gemini/); assert.match(back, /T3 has nobody/);
  const bad = await make({ 'who builds': () => 'no idea', 'who should build': () => 'no idea' }); models(bad); await bad.team.start(() => bad.team.team('Build a shop')); assert.equal(bad.team.run.status, 'merged', bad.text()); assert.deepEqual(bad.team.run.tasks.map((s) => s.owner), ['gpt', 'claude', 'gemini']); assert.match(bad.text(), /did not say who builds what/);
});

test('a single small job: the manager chooses alone, and with nothing to choose nobody is asked', async () => {
  const over = { 'who builds': () => staff(['T1', 'claude', 'quick', 'low', 'one small change']) }, t = await make(over); models(t); await t.team.start(() => t.team.solo('add the types')); assert.equal(ran({ log: [...t.log, { label: 'T2' }, { label: 'T3' }] }).T1, 'claude quick low'); assert.ok(!t.log.some((x) => x.label === 'who should build')); assert.match(t.text(), /Claude Quick 9 · low builds, \w+ reviews\. one small change/);
  const one = await make(over); for (const v of ['gpt', 'gemini']) one.team.auth[v] = { installed: true, signedIn: false, subscription: false }; await one.team.start(() => one.team.solo('add the types')); assert.ok(!one.log.some((x) => x.label === 'who builds'), 'one AI without a list of models');
});

test('when the chosen AI cannot go on, the one that takes over does not get a model of another company', async () => {
  let n = 0; const t = await make({ 'who builds': () => MINE, 'gemini:T1': () => { if (n++ < 5) throw new Error('broken'); } }); models(t); await t.team.start(() => t.team.team('Build a shop'));
  const all = t.log.filter((x) => x.label === 'T1'); assert.deepEqual(all.slice(0, 2).map((x) => [x.vendor, x.model]), [['gemini', 'lite'], ['gemini', undefined]]); assert.notEqual(all.at(-1).vendor, 'gemini'); assert.ok(!LIST.gemini.includes(all.at(-1).model)); assert.equal(t.team.run.status, 'merged', t.text());
});
