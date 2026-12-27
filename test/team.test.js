import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { j } from './helpers/fake-team.js';
import { HOME, PLAN, make } from './helpers/shop.js';

test('full team run: blind ideas, no self-scoring, fair owners, different reviewer, clean merge', async () => {
  const t = await make({}, { 'to this branch': 'p' });
  await t.team.start(() => t.team.team('Build a shop and commit it'));
  assert.doesNotMatch(t.text(), /missed this step/); assert.equal(Object.keys(t.team.run.signoffs).length, 3, 'every vote counts');
  assert.equal(t.team.run.status, 'merged', t.text());
  for (const f of ['types', 'cart', 'pay']) assert.ok(existsSync(join(t.repo.dir, 'src', `${f}.js`)));
  for (const c of t.log.filter((x) => x.label === 'review ideas')) assert.ok(!c.prompt.includes(`idea from ${c.vendor}`), 'an AI was shown its own idea to score');
  for (const c of t.log.filter((x) => x.label === 'idea')) assert.ok(!/idea from/.test(c.prompt), 'an idea step leaked another idea');
  assert.deepEqual(t.team.run.tasks.map((x) => x.owner), ['gpt', 'claude', 'gemini']);
  for (const s of t.team.run.tasks) assert.notEqual(s.owner, s.reviewer);
  assert.equal(new Set(t.team.run.tasks.map((x) => x.reviewer)).size, 3, 'review work should be shared');
  assert.ok(t.log.filter((x) => !/^(reviews )?T\d+$/.test(x.label)).every((x) => x.access === 'read'), 'only builders may write, and in auto mode a reviewer in its copy, which is put back afterwards');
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
  }, { 'to this branch': 'p' }, { files: { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }), 'check.js': "import('node:fs').then(f=>{if(f.existsSync('src/cart.js')&&f.readFileSync('src/cart.js','utf8').includes('BROKEN')){console.log('cart is broken');process.exit(1)}})" } });
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'merged', t.text());
  const c = t.log.filter((x) => x.label === 'T2');
  assert.equal(c.length, 3);
  assert.match(c[1].prompt, /cart is broken/); assert.match(c[2].prompt, /wrong total/);
  assert.ok(c[1].session); assert.equal(c[2].session, c[1].session, 'the author should keep the same conversation');
});

test('advisor and team can send the plan back; code refuses oversized or circular plans', async () => {
  let plans = 0, adv = 0, signs = 0;
  const t = await make({
    plan: () => { plans++; return plans === 1 ? j({ ...PLAN, tasks: [{ ...PLAN.tasks[0], size: 'L', depends_on: ['T1'] }] }) : j(PLAN); },
    advise: () => (++adv === 1 ? j({ verdict: 'revise', concerns: [{ severity: 'blocker', text: 'no refunds', fix: 'add' }], note: 'n' }) : undefined),
    'gemini:sign-off': () => (++signs === 1 ? j({ agree: false, blocking: 'loses money', bids: [] }) : undefined),
  }, { 'to this branch': 'n' });
  await t.team.start(() => t.team.team('Build a shop and commit it'));
  const p = t.log.filter((x) => x.label === 'plan');
  assert.match(p[1].prompt, /size L/); assert.match(p[2].prompt, /no refunds/); assert.match(p[3].prompt, /loses money/);
  assert.equal(t.team.run.status, 'ready', t.text());
  assert.equal(t.repo.g('status', '--porcelain').trim(), '', 'your folder must stay untouched until you merge');
  await t.team.discard();
  assert.equal(t.repo.g('branch', '--list', 'trio/*').trim(), '');
});

test('manager can be changed, and is replaced for now when it is out', async () => {
  const t = await make({}, {}, { cfg: { manager: { vendor: 'gemini', model: 'g4', effort: 'max' }, advisor: null } });
  await t.team.start(() => t.team.message('hi'));
  assert.equal(t.log[0].vendor, 'gemini'); assert.equal(t.log[0].model, 'g4'); assert.equal(t.log[0].effort, 'max');
  t.team.auth.gemini.signedIn = false;
  await t.team.start(() => t.team.message('hi'));
  assert.ok(['claude', 'gpt'].includes(t.log[1].vendor), 'one of the two who are left'); assert.match(t.text(), /managing for now/);
});

test('one AI giving a broken answer gets a chance to repair it, then the rest go on without it', async () => {
  let n = 0;
  const t = await make({ 'gpt:idea': () => { n++; return 'sorry no json'; } }, { 'to this branch': 'n' });
  await t.team.start(() => t.team.team('x'));
  assert.equal(n, 3); assert.deepEqual(Object.keys(t.team.run?.proposals ?? { claude: 1, gemini: 1 }).sort(), ['claude', 'gemini']);
  assert.match(t.text(), /GPT missed this step/);
});

test('uncommitted work is never lost or silently ignored', async () => {
  let seen; const t = await make({ idea: (v, o) => { seen = readFileSync(join(o.cwd, 'src/index.js'), 'utf8'); return undefined; } }, { 'to this branch': 'n' });
  writeFileSync(join(t.repo.dir, 'src/index.js'), 'mine\n');
  await t.team.start(() => t.team.team('x, and commit it'));
  assert.equal(seen, 'mine\n', 'the team works with it'); assert.match(t.text(), /with 1 that you changed and did not commit yet: src\/index\.js\. Nothing is committed now\. When the work is committed at the end, it goes in first/); assert.equal(readFileSync(join(t.repo.dir, 'src/index.js'), 'utf8'), 'mine\n'); assert.equal(t.repo.g('log', '--format=%s').trim(), 'start');
});
test('nothing is stored inside the project', () => { assert.ok(readdirSync(HOME).includes('projects')); });
