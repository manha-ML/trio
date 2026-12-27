// trio warns and recommends, and then does what you want.
import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { j } from './helpers/fake-team.js';
import { server } from './helpers/finish.js';
import { mine, project } from './helpers/project.js';
import { make } from './helpers/shop.js';

test('work for another branch leaves your branch and your open changes alone; a project without a commit goes along', async () => {
  const t = await project({ own: mine }); await t.go('Build a shop on branch feat/shop'); assert.equal(t.state(), t.before); assert.ok(t.repo.g('ls-tree', '-r', '--name-only', 'feat/shop').includes('src/pay.js')); assert.match(t.text(), /still on main, with your own changes still open/);
  const f = await project({ unborn: true, own: mine }); await f.go('Build a shop on branch feat/shop'); assert.equal(f.repo.g('branch', '--show-current').trim(), 'feat/shop', f.text()); assert.ok(existsSync(f.at('src/pay.js')));
  const b = await f.again({ 'Undo "Shop"?': 'y' }); await b.team.start(() => b.team.undo()); assert.equal(f.state(), f.before.replace('A  staged.txt\n', '').replace('?? src/index.js\n', '?? src/index.js\n?? staged.txt\n'), b.said());
});

test('open changes go into the main branch too when you ask for that, and /merge brings them in as well', async () => {
  const t = await project({ own: mine, answers: { 'to this branch': 'm' } }); server(t.repo); t.repo.g('push', '-q', 'origin', 'main'); await t.go('Build a shop on branch feat/shop'); assert.equal(t.repo.g('rev-parse', 'main').trim(), t.repo.g('rev-parse', 'feat/shop').trim(), t.text()); assert.ok(existsSync(t.at('src/pay.js'))); assert.equal(t.read('README.md'), 'my new words\n');
  const m = await project({ own: mine, answers: { 'to this branch': 'n' } }); await m.go(); await m.team.merge(); assert.ok(existsSync(m.at('src/pay.js')), m.text()); assert.equal(m.repo.g('status', '--porcelain', '-uall').trim(), '?? .env\n?? server.pem'); assert.ok(m.subjects().includes('Work in progress before trio'));
});

test('in auto mode something that looks like a key in your own open changes still gets a question', async () => {
  const key = ['sk', 'ant', 'api03', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4'].join('-');
  const run = async (text) => { const t = await project({ mode: 'auto', answers: { 'to this branch': 'n' }, own: ({ write }) => write('notes.txt', `${text}\n`) }); t.team.onItsOwn = true; await t.go('Build a shop and commit it'); return t; };
  const bad = await run(`token = "${key}"`); assert.match(bad.host.lastBody ?? '', /something in notes\.txt looks like a key/); assert.equal(bad.head(), bad.start);
  const fine = await run('only words'); assert.ok(!fine.host.asked.some((q) => /to this branch/.test(q)), fine.host.asked.join('\n')); assert.equal(fine.subjects()[1], 'Work in progress before trio');
  assert.match(fine.text(), /with 1 that you changed and did not commit yet: notes\.txt\. Nothing is committed now/); assert.match(fine.text(), /Committed \w+ to main\. Nothing was pushed\. Before it went the file you had not committed yourself, as a commit of its own\./, 'you are told that your own file went along');
});

test('a folder without git: trio suggests it, and a "no" means one AI does the work right there', async () => {
  const chat = (v, o) => { writeFileSync(join(o.cwd, 'made.txt'), 'x'); return 'done'; };
  const no = await make({ chat }, { 'not a git project': 'n' }); rmSync(join(no.repo.dir, '.git'), { recursive: true, force: true }); await no.team.start(() => no.team.team('Build a shop'));
  assert.equal(no.log.length, 1, no.text()); assert.equal(no.log[0].access, 'write'); assert.equal(no.log[0].cwd, no.repo.dir); assert.match(no.log[0].prompt, /Build a shop/); assert.ok(existsSync(join(no.repo.dir, 'made.txt'))); assert.ok(!existsSync(join(no.repo.dir, '.git')));
  const yes = await make({}, { 'not a git project': 'y', 'to this branch': 'n' }); rmSync(join(yes.repo.dir, '.git'), { recursive: true, force: true }); await yes.team.start(() => yes.team.team('Build a shop')); assert.equal(yes.team.run.status, 'ready', yes.text()); assert.throws(() => yes.repo.g('rev-parse', '-q', '--verify', 'HEAD'), 'git is there, and nothing is committed');
});

test('"commit and push it" about your own files is simply done, without a plan and without a lecture', async () => {
  const t = await make({ chat: () => 'done' }, {}, { mode: 'auto' }); await t.team.start(() => t.team.message('commit and push it')); assert.deepEqual(t.log.map((x) => [x.label, x.access, x.cwd === t.repo.dir]), [['chat', 'write', true]]); assert.match(t.log[0].prompt, /Do this now, yourself[\s\S]*commit and push it/);
  const r = await make({ chat: () => 'started', manager: () => j({ route: 'direct', reply: '', brief: '', kind: 'other', why: '' }) }, {}, { mode: 'auto' }); await r.team.start(() => r.team.message('put my changes on a new branch and start the server')); assert.deepEqual(r.log.map((x) => x.label), ['manager', 'chat']); assert.equal(r.log[1].access, 'write'); assert.equal(r.log[1].session, 'claude-1', 'the same conversation goes on');
  assert.match(r.log[0].prompt, /The user decides[\s\S]*never refuse/); assert.doesNotMatch(r.log[0].prompt, /@gpt/);
  const p = await make({ chat: () => 'x' }, {}, { mode: 'plan' }); await p.team.start(() => p.team.message('commit it')); assert.equal(p.log.length, 0); assert.match(p.text(), /Plan mode only reads/);
});

test('when your branch moved on, trio offers a new branch or a merge instead of stopping', async () => {
  const moved = async (say) => { const t = await project({ answers: { 'What now with': say, 'to this branch': 'p' }, over: { T2: () => { t.write('other.txt', 'x\n'); t.repo.g('add', '-A'); t.repo.g('commit', '-qm', 'something else'); return undefined; } } }); await t.go(); return t; };
  const b = await moved('b'); assert.equal(b.subjects()[0], 'something else', b.text()); assert.ok(b.repo.g('ls-tree', '-r', '--name-only', 'shop').includes('src/pay.js'));
  const m = await moved('j'); assert.ok(existsSync(m.at('src/pay.js')), m.text()); assert.ok(existsSync(m.at('other.txt'))); assert.ok(m.subjects().includes('something else'));
  const s = await project({ answers: { 'to this branch': 'n', 'This work started on': 'y' } }); await s.go(); s.repo.g('checkout', '-q', '-b', 'side'); await s.team.merge(); assert.ok(existsSync(s.at('src/pay.js')), s.text()); assert.equal(s.repo.g('rev-parse', 'main').trim(), s.start);
});

test('when the finished files changed after the review, you choose: look again, or take them as they are', async () => {
  for (const [key, looks] of [['r', 2], ['u', 1]]) {
    const t = await project({ answers: { 'to this branch': 'n' } }); await t.go(); const id = t.team.run.id, dir = t.team.wt(t.team.run, 'main'); writeFileSync(join(dir, 'late.js'), 'x\n'); for (const a of [['add', '-A'], ['commit', '-qm', 'late', '--no-verify']]) t.repo.g('-C', dir, ...a);
    t.host.answers = { 'What now with': key, 'to this branch': 'p' }; await t.team.start(() => t.team.reopen(id)); assert.ok(existsSync(t.at('late.js')), `${key}: ${t.text()}`); assert.equal(t.log.filter((x) => x.label === 'final review').length, looks * 2);
  }
});
