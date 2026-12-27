// A run starts from your files as they are. Nothing is committed for that, and your branch only changes after a yes at the end.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { mine, project } from './helpers/project.js';

test('a project without any commit: no question about a commit, and after a "no" it is exactly as before', async () => {
  let seen; const t = await project({ unborn: true, answers: { 'to this branch': 'n' }, own: mine, over: { T1: (v, o) => { seen = ['README.md', 'staged.txt', 'notes.txt', 'src/index.js', '.env', 'server.pem'].map((f) => existsSync(join(o.cwd, f))); return undefined; } } });
  await t.go(); assert.equal(t.team.run.status, 'ready', t.text()); assert.ok(!t.host.asked.some((q) => /first commit|not committed|git project/i.test(q)), t.host.asked.join('\n'));
  assert.deepEqual(seen, [true, true, true, true, false, false], 'the team has your files, but no keys'); assert.match(t.text(), /may hold secrets: server\.pem/);
  assert.equal(t.head(), null); assert.equal(t.state(), t.before); assert.match(t.host.lastBody, /^Branch +main \(its first commit\)$/m); assert.match(t.host.lastBody, /^Also +your own 4 files, as a commit of their own before it$/m);
});

test('a project without any commit: a yes at the end makes your commit and the one of the team, and /undo goes all the way back', async () => {
  const t = await project({ unborn: true, own: mine }); await t.go(); assert.equal(t.subjects().length, 2, t.text()); assert.equal(t.subjects()[1], 'First commit'); assert.ok(existsSync(t.at('src/pay.js')));
  assert.equal(t.repo.g('status', '--porcelain', '-uall').trim(), '?? .env\n?? server.pem'); assert.deepEqual(t.repo.g('show', '--format=', '--name-only', 'HEAD').trim().split('\n').sort(), ['src/cart.js', 'src/pay.js', 'src/types.js']);
  assert.equal(t.repo.g('for-each-ref', 'refs/trio').trim(), '', 'nothing of trio is left behind');
  const b = await t.again({ 'Undo "Shop"?': 'y' }); await b.team.start(() => b.team.undo()); assert.equal(t.head(), null, b.said()); assert.ok(!existsSync(t.at('src/pay.js'))); assert.equal(t.read('README.md'), 'my new words\n'); assert.equal(t.read('notes.txt'), 'loose\n');
  const [, a, c] = /git reset (\w+), then git merge (\w+)/.exec(b.said()); t.repo.g('reset', '-q', a); t.repo.g('merge', '-q', c); assert.ok(existsSync(t.at('src/pay.js')), 'the way back that trio names works');
});

test('open changes: the team works with them, nothing moves meanwhile, and work in the very same file lands', async () => {
  let during, got; const t = await project({ own: mine, over: { T2: (v, o) => { during = t.state(); got = readFileSync(join(o.cwd, 'README.md'), 'utf8'); writeFileSync(join(o.cwd, 'README.md'), `${got}and the team's\n`); return undefined; } } });
  await t.go(); assert.equal(got, 'my new words\n'); assert.equal(during, t.before, 'branch, files and what you staged stay as they are while the team works');
  assert.deepEqual(t.subjects().slice(1), ['Work in progress before trio', 'start'], t.text()); assert.equal(t.read('README.md'), "my new words\nand the team's\n"); assert.equal(t.repo.g('status', '--porcelain', '-uall').trim(), '?? .env\n?? server.pem'); assert.match(t.host.lastBody, /^Also +the 3 files you had not committed at the start, as a commit of their own before it$/m);
  // Undo gives back your open changes, not only your last commit.
  const b = await t.again({ 'Undo "Shop"?': 'y' }); await b.team.start(() => b.team.undo()); assert.equal(t.head(), t.start, b.said()); assert.equal(t.read('README.md'), 'my new words\n'); assert.equal(t.read('staged.txt'), 'staged\n'); assert.match(t.repo.g('status', '--porcelain'), /^ M README\.md$/m);
  const [, a, c] = /git reset (\w+), then git merge (\w+)/.exec(b.said()); t.repo.g('reset', '-q', a); t.repo.g('merge', '-q', c); assert.equal(t.read('README.md'), "my new words\nand the team's\n");
});

test('when you change the same file while the team works, nothing of yours is touched and nothing is committed', async () => {
  for (const unborn of [false, true]) {
    let then; const t = await project({ unborn, own: mine, over: { T2: (v, o) => { writeFileSync(join(o.cwd, 'README.md'), 'from the team\n'); t.write('README.md', 'my newest words\n'); then = t.state(); return undefined; } } });
    await t.go(); assert.match(t.text(), /Nothing was committed or pushed/); assert.equal(t.state(), then, unborn ? 'unborn' : 'open changes'); assert.equal(t.read('README.md'), 'my newest words\n'); assert.equal(t.team.run.status, 'ready', 'the work is kept');
  }
});

test('you may commit or put away your own changes while the team works, and the work still lands', async () => {
  for (const unborn of [false, true]) {
    const t = await project({ unborn, own: ({ write }) => write('README.md', 'my new words\n'), over: { T2: () => { t.repo.g('add', '-A'); t.repo.g('commit', '-qm', 'my own commit'); return undefined; } } });
    await t.go(); assert.deepEqual(t.subjects().slice(1), ['my own commit', ...(unborn ? [] : ['start'])], t.text()); assert.equal(t.repo.g('status', '--porcelain').trim(), ''); assert.ok(existsSync(t.at('src/pay.js')));
  }
  const s = await project({ own: ({ write }) => write('README.md', 'my new words\n'), over: { T2: () => { s.repo.g('stash', '-q'); return undefined; } } });
  await s.go(); assert.ok(existsSync(s.at('src/pay.js')), s.text()); assert.equal(s.repo.g('status', '--porcelain').trim(), ''); s.repo.g('stash', 'pop', '-q'); assert.equal(s.read('README.md'), 'my new words\n');
  const b = await s.again({ 'Undo "Shop"?': 'y' }); await b.team.start(() => b.team.undo()); assert.equal(s.head(), s.start, b.said()); assert.equal(s.read('README.md'), 'my new words\n', 'undo opens them again'); assert.ok(!existsSync(s.at('src/pay.js')));
});

test('with Windows line endings your files come through unchanged, there and back', async () => {
  const crlf = 'one\r\ntwo\r\n', t = await project({ own: ({ write, g }) => { g('config', 'core.autocrlf', 'true'); write('README.md', crlf); write('notes.txt', crlf); }, over: { T2: (v, o) => { writeFileSync(join(o.cwd, 'notes.txt'), `${readFileSync(join(o.cwd, 'notes.txt'), 'utf8')}three\r\n`); return undefined; } } });
  await t.go(); assert.equal(t.read('notes.txt'), `${crlf}three\r\n`, t.text()); assert.equal(t.read('README.md'), crlf); assert.equal(t.repo.g('status', '--porcelain').trim(), '');
  const b = await t.again({ 'Undo "Shop"?': 'y' }); await b.team.start(() => b.team.undo()); assert.equal(t.head(), t.start, b.said()); assert.equal(t.read('notes.txt'), crlf); assert.equal(t.read('README.md'), crlf);
});
