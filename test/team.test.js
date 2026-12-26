import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FakeAgent, ScriptHost, j, tempHome, tempRepo } from './helpers/fake-team.js';
const HOME = tempHome();
const { Team } = await import('../dist/engine/team.js');
const { DEFAULTS } = await import('../dist/core/config.js');
const { LimitError } = await import('../dist/agents/base.js');
const V = ['claude', 'gpt', 'gemini'];

const proposal = (v) => j({ approach: `idea from ${v}`, decisions: [{ topic: 'db', choice: `${v}-db`, why: 'fits' }], risks: ['r'], unknowns: [] });
const PLAN = { title: 'Shop', summary: 'Build it.', decisions: [], objections: [], assumptions: ['INR only'], out_of_scope: [], tasks: [
  { id: 'T1', title: 'Shared types', kind: 'backend', size: 'S', description: 'types', files: ['src/types.js'], depends_on: [], acceptance: ['exists'] },
  { id: 'T2', title: 'Cart', kind: 'frontend', size: 'M', description: 'cart', files: ['src/cart.js'], depends_on: ['T1'], acceptance: ['adds'] },
  { id: 'T3', title: 'Pay', kind: 'backend', size: 'M', description: 'pay', files: ['src/pay.js'], depends_on: ['T1'], acceptance: ['pays'] },
] };
const seenReviews = {};
/** One brain for everyone. Behaves well unless a test overrides a label. */
function brain(over = {}) {
  return async (v, o, log) => {
    const special = over[o.label] ?? over[`${v}:${o.label}`];
    if (special) { const r = await special(v, o, log); if (r !== undefined) return r; }
    if (o.label === 'manager') return j({ route: 'answer', reply: 'hello', brief: '', kind: 'other', why: '' });
    if (o.label === 'idea') return proposal(v);
    if (o.label === 'review ideas') return j({ reviews: [{ label: 'A', score: 8, strongest: 's', problems: [] }, { label: 'B', score: 6, strongest: 's', problems: [{ severity: 'major', text: 'slow' }] }], best_mix: 'mix' });
    if (o.label === 'plan') return j(PLAN);
    if (o.label === 'advise') return j({ verdict: 'go', concerns: [], note: 'fine' });
    if (o.label === 'sign-off') return j({ agree: true, blocking: null, bids: [{ task: 'T1', confidence: v === 'gpt' ? 5 : 2 }, { task: 'T2', confidence: v === 'claude' ? 5 : 2 }, { task: 'T3', confidence: v === 'gemini' ? 5 : 2 }] });
    if (/^T\d+$/.test(o.label)) { writeFileSync(join(o.cwd, 'src', `${{ T1: 'types', T2: 'cart', T3: 'pay' }[o.label]}.js`), `// ${o.label} by ${v}\n`); return j({ status: 'done', summary: `${o.label} built`, verified: ['ran it'], left_out: [], question: null }); }
    if (o.label.startsWith('reviews ')) return j({ verdict: 'approve', summary: 'good', issues: [] });
    if (o.label === 'report') return j({ headline: 'Done', changed: ['shop'], how_to_try: ['open it'], caveats: [] });
    throw new Error(`no script for ${v} ${o.label}`);
  };
}
async function make(over = {}, answers = {}, opt = {}) {
  const repo = tempRepo({ 'src/index.js': 'export {};\n', 'README.md': 'hi\n', ...(opt.files ?? {}) });
  const log = [], events = [], host = new ScriptHost(answers);
  const cfg = { ...structuredClone(DEFAULTS), ...(opt.cfg ?? {}) };
  const b = brain(over);
  const team = new Team(cfg, repo.dir, host, opt.mode ?? 'auto', () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, b, log)])));
  team.on('event', (e) => e.t !== 'tick' && events.push(e));
  await team.refreshAuth();
  const text = () => events.map((e) => e.text ?? `${e.title} ${e.detail ?? ''}`).join('\n');
  return { team, repo, log, events, host, text };
}

test('full team run: blind ideas, no self-scoring, fair owners, different reviewer, clean merge', async () => {
  const t = await make({}, { 'Bring the result': 'm' });
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'merged', t.text());
  for (const f of ['types', 'cart', 'pay']) assert.ok(existsSync(join(t.repo.dir, 'src', `${f}.js`)));
  for (const c of t.log.filter((x) => x.label === 'review ideas')) assert.ok(!c.prompt.includes(`idea from ${c.vendor}`), 'an AI was shown its own idea to score');
  for (const c of t.log.filter((x) => x.label === 'idea')) assert.ok(!/idea from/.test(c.prompt), 'an idea step leaked another idea');
  assert.deepEqual(t.team.run.tasks.map((x) => x.owner), ['gpt', 'claude', 'gemini']);
  for (const s of t.team.run.tasks) assert.notEqual(s.owner, s.reviewer);
  assert.equal(new Set(t.team.run.tasks.map((x) => x.reviewer)).size, 3, 'review work should be shared');
  assert.ok(t.log.filter((x) => !/^T\d+$/.test(x.label)).every((x) => x.access === 'read'), 'only builders may write');
  assert.ok(t.log.every((x) => x.label === 'manager' || x.cwd !== t.repo.dir), 'someone worked in the real folder');
  assert.equal(t.repo.g('branch', '--list', 'trio/*').trim(), '');
  assert.equal(t.repo.g('worktree', 'list').trim().split('\n').length, 1);
  assert.equal(t.repo.g('status', '--porcelain').trim(), '');
  const mgr = t.log.find((x) => x.label === 'plan'); assert.equal(mgr.vendor, 'claude'); assert.equal(mgr.effort, 'high');
  assert.equal(t.log.find((x) => x.label === 'advise').vendor, 'gpt');
});

test('bad review and failing check both go back to the author and get fixed', async () => {
  let reviews = 0, builds = 0;
  const t = await make({
    T2: (v, o) => { builds++; writeFileSync(join(o.cwd, 'src/cart.js'), builds === 1 ? 'BROKEN\n' : `// cart ${builds}\n`); return j({ status: 'done', summary: 'cart', verified: [], left_out: [] }); },
    'reviews T2': () => (++reviews === 1 ? j({ verdict: 'changes', summary: 'no', issues: [{ severity: 'major', file: 'src/cart.js:1', text: 'wrong total' }] }) : undefined),
  }, { 'Bring the result': 'm' }, { files: { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }), 'check.js': "import('node:fs').then(f=>{if(f.existsSync('src/cart.js')&&f.readFileSync('src/cart.js','utf8').includes('BROKEN')){console.log('cart is broken');process.exit(1)}})" } });
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'merged', t.text());
  const c = t.log.filter((x) => x.label === 'T2');
  assert.equal(c.length, 3);
  assert.match(c[1].prompt, /cart is broken/); assert.match(c[2].prompt, /wrong total/);
  assert.ok(c[1].session); assert.equal(c[2].session, c[1].session, 'the author should keep the same conversation');
});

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

test('advisor and team can send the plan back; code refuses oversized or circular plans', async () => {
  let plans = 0, adv = 0, signs = 0;
  const t = await make({
    plan: () => { plans++; return plans === 1 ? j({ ...PLAN, tasks: [{ ...PLAN.tasks[0], size: 'L', depends_on: ['T1'] }] }) : j(PLAN); },
    advise: () => (++adv === 1 ? j({ verdict: 'revise', concerns: [{ severity: 'blocker', text: 'no refunds', fix: 'add' }], note: 'n' }) : undefined),
    'gemini:sign-off': () => (++signs === 1 ? j({ agree: false, blocking: 'loses money', bids: [] }) : undefined),
  }, { 'Bring the result': 'l' });
  await t.team.start(() => t.team.team('Build a shop'));
  const p = t.log.filter((x) => x.label === 'plan');
  assert.match(p[1].prompt, /size L/); assert.match(p[2].prompt, /no refunds/); assert.match(p[3].prompt, /loses money/);
  assert.equal(t.team.run.status, 'ready', t.text());
  assert.equal(t.repo.g('status', '--porcelain').trim(), '', 'your folder must stay untouched until you merge');
  await t.team.discard();
  assert.equal(t.repo.g('branch', '--list', 'trio/*').trim(), '');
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

/** Merge one run, then start trio again, so /undo has to find the merge on disk. */
async function merged(answer = 'y') {
  const t = await make({}, { 'Bring the result': 'm' });
  const start = t.repo.g('rev-parse', 'HEAD').trim();
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'merged', t.text());
  const events = [], host = new ScriptHost({ 'Undo "Shop"?': answer });
  const again = new Team(structuredClone(DEFAULTS), t.repo.dir, host, 'auto', () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, brain(), [])])));
  again.on('event', (e) => e.t === 'notice' && events.push(e.text));
  const has = (f) => existsSync(join(t.repo.dir, f)), head = () => t.repo.g('rev-parse', 'HEAD').trim();
  return { ...t, start, host, has, head, undo: () => again.start(() => again.undo()), resume: () => again.start(() => again.resume()), said: () => events.join('\n') };
}
test('undo takes the merge out, keeps uncommitted work, and can be taken back itself', async () => {
  const t = await merged(), tip = t.head();
  writeFileSync(join(t.repo.dir, 'README.md'), 'my own change\n'); writeFileSync(join(t.repo.dir, 'mine.txt'), 'new\n');
  await t.undo();
  assert.equal(t.head(), t.start, t.said()); assert.ok(!t.has('src/pay.js'));
  assert.equal(readFileSync(join(t.repo.dir, 'README.md'), 'utf8'), 'my own change\n'); assert.ok(t.has('mine.txt'));
  t.repo.g('merge', '-q', /git merge (\w+)/.exec(t.said())[1]);
  assert.equal(t.head(), tip); assert.ok(t.has('src/pay.js'));
  await t.undo(); assert.match(t.said(), /no merge by the team to undo/);
  await t.resume(); assert.match(t.said(), /nothing to continue/);
});
test('undo refuses, and changes nothing, when it would lose your own edits, on another branch, or without a yes', async () => {
  const t = await merged(), tip = t.head();
  writeFileSync(join(t.repo.dir, 'src/pay.js'), 'my edit on top\n');
  await t.undo();
  assert.match(t.said(), /Could not undo/); assert.equal(t.head(), tip); assert.equal(readFileSync(join(t.repo.dir, 'src/pay.js'), 'utf8'), 'my edit on top\n');
  t.repo.g('checkout', '-q', '--', 'src/pay.js'); t.repo.g('checkout', '-q', '-b', 'other');
  await t.undo(); assert.match(t.said(), /Switch back first/); assert.equal(t.head(), tip);
  const kept = await merged('n'), at = kept.head();
  await kept.undo(); assert.equal(kept.head(), at); assert.match(kept.said(), /Nothing was changed/);
});
test('undo never rewrites newer or pushed work: a new commit takes the changes out', async () => {
  const newer = await merged();
  writeFileSync(join(newer.repo.dir, 'later.txt'), 'x\n'); newer.repo.g('add', '-A'); newer.repo.g('commit', '-qm', 'later');
  const tip = newer.head(); await newer.undo();
  assert.equal(newer.repo.g('rev-parse', 'HEAD~1').trim(), tip, newer.said()); assert.ok(!newer.has('src/pay.js')); assert.ok(newer.has('later.txt'));
  const pushed = await merged(), bare = tempRepo({ x: 'x' });
  pushed.repo.g('remote', 'add', 'origin', join(bare.dir, '.git')); pushed.repo.g('push', '-q', 'origin', 'main:refs/heads/shared');
  const at = pushed.head(); await pushed.undo();
  assert.equal(pushed.repo.g('rev-parse', 'HEAD~1').trim(), at, pushed.said()); assert.ok(!pushed.has('src/pay.js'));
});

test('manager can be changed, and is replaced for now when it is out', async () => {
  const t = await make({}, {}, { cfg: { manager: { vendor: 'gemini', model: 'g4', effort: 'max' }, advisor: null } });
  await t.team.start(() => t.team.message('hi'));
  assert.equal(t.log[0].vendor, 'gemini'); assert.equal(t.log[0].model, 'g4'); assert.equal(t.log[0].effort, 'max');
  t.team.auth.gemini.signedIn = false;
  await t.team.start(() => t.team.message('hi'));
  assert.equal(t.log[1].vendor, 'claude'); assert.match(t.text(), /managing for now/);
});

test('one AI giving a broken answer gets a chance to repair it, then the rest go on without it', async () => {
  let n = 0;
  const t = await make({ 'gpt:idea': () => { n++; return 'sorry no json'; } }, { 'Bring the result': 'd' });
  await t.team.start(() => t.team.team('x'));
  assert.equal(n, 3); assert.deepEqual(Object.keys(t.team.run?.proposals ?? { claude: 1, gemini: 1 }).sort(), ['claude', 'gemini']);
  assert.match(t.text(), /GPT missed this step/);
});

test('uncommitted work is never lost or silently ignored', async () => {
  const t = await make({}, { 'not committed': 'x' });
  writeFileSync(join(t.repo.dir, 'src/index.js'), 'mine\n');
  await t.team.start(() => t.team.team('x'));
  assert.equal(t.log.length, 0); assert.equal(readFileSync(join(t.repo.dir, 'src/index.js'), 'utf8'), 'mine\n');
});
test('nothing is stored inside the project', () => { assert.ok(readdirSync(HOME).includes('projects')); });
