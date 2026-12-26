// Tasks that change no file are accepted on their report, and an AI that does not work is named with its real error.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { FakeAgent, j, tempRepo } from './helpers/fake-team.js';
import { DEFAULTS, PLAN, Team, V, brain, make } from './helpers/shop.js';
import { open, wait } from './helpers/terminal.js';
process.env.WT_SESSION ??= 'test';
const { createElement: h } = await import('react');
const { App } = await import('../dist/ui/app.js');
const { Store } = await import('../dist/ui/store.js');
const opened = []; after(() => { for (const x of opened) { x.team.stop(); x.term.close(); } });
const report = (summary, verified = []) => j({ status: 'done', summary, verified, left_out: [], question: null });
const look = { ...PLAN.tasks[0], id: 'T1', title: 'Look first', description: 'find out what is there', files: [], acceptance: ['says which Node runs'], read_only: true };

test('a read-only task is accepted on its report, and the next tasks get to read it', async () => {
  const checked = [], t = await make({
    plan: () => j({ ...PLAN, tasks: [look, { ...PLAN.tasks[1], depends_on: ['T1'] }] }),
    T1: (v, o) => { assert.match(o.prompt, /Change no file/); writeFileSync(join(o.cwd, 'src', 'oops.js'), 'x\n'); return report('Node 22.4 runs here', ['node --version']); },
    'reviews T1': (v, o) => { checked.push(existsSync(join(o.cwd, 'src', 'oops.js'))); assert.match(o.prompt, /only had to find something out/); assert.match(o.prompt, /Node 22\.4 runs here/); assert.doesNotMatch(o.prompt, /```diff/); },
  }, { 'to this branch': 'p', 'Build this?': 's' });
  t.team.project.checks = ['node -e "process.exit(0)"']; t.team.project.confirmed = true;
  await t.team.start(() => t.team.team('shop'));
  assert.doesNotMatch(t.host.asked.join('\n'), /still not accepted/); assert.deepEqual(checked, [false], 'what it changed was put back before the review');
  assert.equal(t.log.filter((x) => x.label === 'T1').length, 1, 'no second round'); assert.match(t.text(), /T1 only had to find something out/);
  const next = t.log.find((x) => x.label === 'T2'); assert.match(next.prompt, /T1: Node 22\.4 runs here\s+Verified: node --version/);
  assert.ok(existsSync(join(t.repo.dir, 'src/cart.js'))); assert.ok(!existsSync(join(t.repo.dir, 'src/oops.js'))); assert.match(t.text(), /only a report\] Look first/);
});

test('a task that turns out to need no change is judged by another AI, not failed', async () => {
  let asked = 0; const t = await make({ T1: () => report('It already works, I ran it'), 'reviews T1': (v, o) => { asked++; assert.match(o.prompt, /done without a change/); } }, { 'to this branch': 'p' });
  await t.team.start(() => t.team.solo('check that the shop starts'));
  assert.equal(asked, 1); assert.doesNotMatch(t.host.asked.join('\n'), /still not accepted|to this branch/); assert.match(t.text(), /No file had to change, so there is nothing to merge/);
  assert.equal(t.team.run.status, 'reported'); await t.team.start(() => t.team.merge()); assert.match(t.text(), /That run changed no file/); await t.team.start(() => t.team.resume()); assert.match(t.text(), /There is nothing to continue/);
  // The reviewer can still say that work is missing, and then it goes back like any other.
  let round = 0; const again = await make({ T1: (v, o) => (round++ ? undefined : report('Nothing to do')), 'reviews T1': () => (round === 1 ? j({ verdict: 'changes', summary: 'no', issues: [{ severity: 'blocker', file: '', text: 'the types are missing' }] }) : undefined) }, { 'to this branch': 'p' });
  await again.team.start(() => again.team.solo('add the types')); assert.equal(round, 2); assert.ok(existsSync(join(again.repo.dir, 'src/types.js')));
});

test('an AI that did nothing never passes when nobody else can look', async () => {
  const t = await make({ T1: () => report('Done!') }, { 'still not accepted': 's' }); for (const v of ['gpt', 'gemini']) t.team.auth[v] = { installed: true, signedIn: false, subscription: false };
  await t.team.start(() => t.team.solo('add the types')); assert.match(t.host.asked.join('\n'), /still not accepted/); assert.match(t.host.lastBody, /No code was written/);
});

test('an AI that fails is named with its real error, in the chat, in the plan and in the log', async () => {
  const why = 'initialize got no answer in 60s: connect ECONNREFUSED'; let broken = true;
  const t = await make({ 'gemini:idea': () => { throw new Error(why); }, 'gemini:review ideas': () => { throw new Error(why); }, 'gemini:sign-off': () => { broken = false; } }, { 'Build this?': 'k' });
  t.team.auth.gpt = { installed: true, signedIn: false, subscription: false, problem: 'token expired' };
  await t.team.start(() => t.team.team('shop')); const s = t.text();
  assert.match(s, /Not taking part: GPT token expired\. Run \/login gpt/); assert.match(s, new RegExp(`Gemini missed this step: ${why}`)); assert.match(s, new RegExp(`Not part of this plan[\\s\\S]*GPT token expired[\\s\\S]*Gemini had a problem with "idea": ${why}`));
  assert.equal(broken, false); assert.equal(t.team.problem('gemini'), '', 'it worked again, so the problem is gone'); assert.match(t.team.problem('gpt'), /token expired/);
  const rows = readFileSync(join(t.team.store, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.t === 'turn');
  assert.ok(rows.some((r) => r.who === 'gemini' && r.error === why)); assert.ok(rows.some((r) => r.who === 'claude' && r.label === 'plan' && r.effort === 'high' && !r.error));
});

test('the problem stays on screen until that AI works again', async () => {
  const store = new Store(), cfg = structuredClone(DEFAULTS); cfg.manager = { vendor: 'gemini' }; let fail = true;
  const team = new Team(cfg, tempRepo({ 'a.js': '1\n' }).dir, store, 'ask', () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, brain({ manager: () => { if (fail) throw new Error('agy exited with code 3: disk full'); } }), [])])));
  team.on('event', (e) => store.hear(e));
  const term = await open(h(App, { ctx: { team, store, yolo: false, leave() {}, clear() {}, say() {}, note() {}, chats: { list: () => [] } }, history: [] }), { columns: 100 }); opened.push({ team, term });
  await team.refreshAuth(); await team.start(() => team.message('hi')); store.add({ t: 'phase', title: 'x' });
  await term.see(/\? keys\s+\S+ Gemini had a problem with "manager": agy exited with code 3: disk full/);
  fail = false; await team.start(() => team.message('hi')); await wait(150); assert.doesNotMatch(term.text().split('? keys').at(-1), /disk full/);
});

test('a first message waits for the sign-in check, so nobody is left out for being slow', async () => {
  const t = await make(); t.team.auth = {}; for (const v of V) { const a = t.team.agents[v]; a.auth = async () => { await wait(v === 'claude' ? 300 : 0); return { installed: true, signedIn: true, subscription: true }; }; }
  void t.team.refreshAuth(); await t.team.start(() => t.team.message('hi')); assert.equal(t.log.at(-1).vendor, 'claude', 'the manager, not whoever was first');
});
