// Finished work simply lands in your files: not committed, not staged and without a question.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { j } from './helpers/fake-team.js';
import { make } from './helpers/shop.js';
import { server } from './helpers/finish.js';
const read = (t, f) => readFileSync(join(t.repo.dir, f), 'utf8').replace(/\r\n/g, '\n'), put = (t, f, s) => writeFileSync(join(t.repo.dir, f), s), heads = (t) => t.repo.g('for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads').trim();
const run = async (goal, mode, over = {}, answers = {}, opt = {}) => { const t = await make(over, answers, { mode, ...opt }); t.team.onItsOwn = true; const srv = server(t.repo), before = heads(t), staged = t.repo.g('diff', '--cached').trim(); return { ...t, srv, before, staged, go: () => t.team.start(() => t.team.solo(goal)) }; };

test('the finished work is in your folder, in every mode, and nobody asks about a commit', async () => {
  await Promise.all(['ask', 'edits', 'auto', 'yolo'].map(async (mode) => {
    const t = await run('add the types', mode); put(t, 'README.md', 'my own open change\n'); await t.go();
    assert.match(read(t, 'src/types.js'), /T1 by/, mode); assert.equal(read(t, 'README.md'), 'my own open change\n'); assert.equal(heads(t), t.before, 'no branch moved, none is left over'); assert.equal(t.repo.g('diff', '--cached').trim(), '', 'nothing is staged'); assert.equal(t.srv.at('main'), null);
    assert.deepEqual(t.host.asked.filter((q) => /commit|push|branch/i.test(q)), [], mode); assert.doesNotMatch(t.text().replace(/Nothing was committed\./, ''), /commit|push/i); assert.match(t.text(), /In your folder now: src\/types\.js\. Nothing was committed\. \/undo takes it back\./); assert.equal(t.team.waiting().length, 0, 'nothing is left open');
  }));
});
test('a project without any commit: the same, and there is still no commit after it', async () => {
  const t = await run('add the types', 'auto'); t.repo.g('update-ref', '-d', 'HEAD'); t.repo.g('rm', '-rq', '--cached', '.'); await t.go();
  assert.match(read(t, 'src/types.js'), /T1 by/); assert.throws(() => t.repo.g('rev-parse', '--verify', 'HEAD')); assert.deepEqual(t.host.asked.filter((q) => /commit|push|git/i.test(q)), []);
});
test('one prompt after the other builds on what is in the folder, and /undo takes back only the last', async () => {
  let n = 0; const t = await run('first', 'auto', { T1: async (v, o) => { const f = join(o.cwd, 'src', 'a.js'), old = existsSync(f) ? readFileSync(f, 'utf8') : ''; writeFileSync(f, `${old}line ${++n}\n`); return undefined; } }, { Undo: 'y' });
  await t.go(); assert.equal(read(t, 'src/a.js'), 'line 1\n'); await t.team.start(() => t.team.solo('second')); assert.equal(read(t, 'src/a.js'), 'line 1\nline 2\n'); put(t, 'README.md', 'mine, later\n');
  const id = t.team.run.id; await t.team.undo(); assert.equal(read(t, 'src/a.js'), 'line 1\n'); assert.equal(read(t, 'README.md'), 'mine, later\n'); await t.team.reopen(id); assert.equal(read(t, 'src/a.js'), 'line 1\nline 2\n'); await t.team.undo(); await t.team.undo(); assert.equal(existsSync(join(t.repo.dir, 'src/a.js')), false); assert.equal(heads(t), t.before); assert.match(await t.team.diff(), /line 1/);
});
test('you changed the same lines meanwhile: yours stays unless you say otherwise, and a copy of it is kept', async () => {
  await Promise.all([['m', 'mine\n'], ['t', 'team\n'], ['n', 'mine\n']].map(async ([answer, want]) => {
    let t; const over = { T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'same.js'), 'team\n'); writeFileSync(join(o.cwd, 'src', 'new.js'), 'new\n'); put(t, 'src/same.js', 'mine\n'); return undefined; } };
    t = await run('change it', 'auto', over, { 'at the same places': answer }, { files: { 'src/same.js': 'old\n' } }); await t.go(); assert.equal(read(t, 'src/same.js'), want, answer); assert.equal(existsSync(join(t.repo.dir, 'src/new.js')), answer !== 'n', answer);
    if (answer === 'n') assert.equal(t.team.waiting().length, 1); if (answer === 't') { t.host.answers = { Undo: 'y' }; await t.team.undo(); assert.equal(read(t, 'src/same.js'), 'mine\n', 'and /undo brings yours back'); }
  }));
  // Another place in the same file is no clash.
  let t; const far = Array.from({ length: 30 }, (_, i) => `l${i}`); t = await run('x', 'auto', { T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'far.js'), [...far.slice(0, 29), 'team'].join('\n') + '\n'); put(t, 'src/far.js', ['mine', ...far.slice(1)].join('\n') + '\n'); return undefined; } }, {}, { files: { 'src/far.js': far.join('\n') + '\n' } }); await t.go(); const got = read(t, 'src/far.js').trim().split('\n'); assert.deepEqual([got[0], got[29]], ['mine', 'team']);
});
test('pictures, old encodings and odd names arrive byte for byte, also with Windows line endings', async () => {
  const bytes = Buffer.from([0, 255, 13, 10, 200, 7]), latin = Buffer.from([0x63, 0x61, 0x66, 0xe9, 10]), t = await run('x', 'auto', { T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', '[id] a.bin'), bytes); writeFileSync(join(o.cwd, 'src', 'latin.txt'), latin); writeFileSync(join(o.cwd, 'src', 'crlf.txt'), 'one\r\ntwo\r\nthree\r\n'); return undefined; } }, {}, { files: { 'src/crlf.txt': 'one\r\ntwo\r\n' } });
  t.repo.g('config', 'core.autocrlf', 'true'); await t.go(); assert.deepEqual(readFileSync(join(t.repo.dir, 'src/[id] a.bin')), bytes); assert.equal(readFileSync(join(t.repo.dir, 'src/latin.txt')).includes(0xe9), true); assert.equal(readFileSync(join(t.repo.dir, 'src/crlf.txt'), 'utf8'), 'one\r\ntwo\r\nthree\r\n');
});
test('on Windows your files keep the line endings they have, with git and without', async () => {
  await Promise.all([true, false].map(async (git) => {
    const t = await run('x', 'auto', { T1: async (v, o) => { for (const [f, end] of [['lf.sh', '\n'], ['crlf.txt', '\r\n']]) { const p = join(o.cwd, 'src', f); writeFileSync(p, `${readFileSync(p, 'utf8')}three${end}`); } writeFileSync(join(o.cwd, 'src', 'new.sh'), 'a\nb\n'); return undefined; } }, { Undo: 'y' }, { files: { 'src/lf.sh': 'one\ntwo\n' } }), raw = (f) => readFileSync(join(t.repo.dir, 'src', f), 'utf8');
    put(t, 'src/crlf.txt', 'one\r\ntwo\r\n'); if (git) t.repo.g('config', 'core.autocrlf', 'true'); else rmSync(join(t.repo.dir, '.git'), { recursive: true, force: true });
    await t.go(); assert.equal(raw('lf.sh'), 'one\ntwo\nthree\n', `git: ${git}`); assert.equal(raw('crlf.txt'), 'one\r\ntwo\r\nthree\r\n'); await t.team.undo(); assert.equal(raw('lf.sh'), 'one\ntwo\n'); assert.equal(raw('crlf.txt'), 'one\r\ntwo\r\n');
  }));
  const all = await run('x', 'auto', { T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'new.sh'), 'a\nb\n'); return undefined; } }); all.repo.g('config', 'core.autocrlf', 'true'); await all.go(); assert.equal(readFileSync(join(all.repo.dir, 'src/new.sh'), 'utf8'), 'a\nb\n', 'a new file is like the ones around it');
});
test('you ask for it: then it is committed and pushed as before', async () => {
  const t = await run('add the types, commit and push', 'auto'); await t.go(); assert.notEqual(t.srv.at('main'), null); assert.equal(t.repo.g('status', '--porcelain').trim(), '');
  const q = await run('add the types and commit it', 'ask', {}, { 'to this branch?': 'f' }); await q.go(); assert.ok(q.host.asked.some((x) => /^Commit/.test(x))); assert.match(read(q, 'src/types.js'), /T1 by/, 'and even then you can say: only the files'); assert.equal(heads(q), q.before);
  const no = await run('add the types, but do not commit anything', 'auto'); await no.go(); assert.equal(heads(no), no.before); assert.match(read(no, 'src/types.js'), /T1 by/);
});
test('a folder without git: no question and no .git in it, and still the review, several prompts and /undo', async () => {
  const t = await make({}, { Undo: 'y' }, { mode: 'ask' }); t.team.onItsOwn = true; rmSync(join(t.repo.dir, '.git'), { recursive: true, force: true }); put(t, 'README.md', 'mine\n');
  await t.team.start(() => t.team.solo('add the types')); assert.match(read(t, 'src/types.js'), /T1 by/); assert.ok(t.log.some((x) => x.label === 'reviews T1')); assert.deepEqual(t.host.asked, []); assert.deepEqual(readdirSync(t.repo.dir).sort(), ['README.md', 'src']);
  await t.team.start(() => t.team.team('the rest')); assert.match(read(t, 'src/pay.js'), /T3/); await t.team.undo(); assert.equal(existsSync(join(t.repo.dir, 'src/pay.js')), false); assert.match(read(t, 'src/types.js'), /T1/); assert.equal(read(t, 'README.md'), 'mine\n');
  rmSync(join(t.repo.dir, 'src/types.js')); const said = t.events.length; await t.team.start(() => t.team.solo('more, commit and push it')); assert.ok(!t.events.slice(said).some((e) => /When the work is committed/.test(e.text ?? ''))); assert.match(t.text(), /This folder has no git, so there is nothing to commit to\. If you want that, write: set up git here and commit it/); assert.equal(existsSync(join(t.repo.dir, '.git')), false);
  // A folder with other projects in it is not copied. There one AI works right in it, and that is said.
  const many = await make({ chat: () => ({ text: 'ok' }) }, {}, { mode: 'auto' }), dir = many.repo.dir; mkdirSync(join(dir, 'app')); renameSync(join(dir, '.git'), join(dir, 'app', '.git')); await many.team.start(() => many.team.solo('one')); assert.deepEqual(many.host.asked, []); assert.match(many.text(), /There are git projects inside this folder, so there is no review and no \/undo here\./); assert.equal(many.log.at(-1).label, 'chat');
});
test('a new .env from the team arrives, one of yours is never replaced, and neither is ever committed', async () => {
  const over = { T1: async (v, o) => { writeFileSync(join(o.cwd, '.env'), 'PORT=1\n'); writeFileSync(join(o.cwd, 'src', '.env.staging'), 'PORT=2\n'); return undefined; } };
  const t = await run('add the types', 'auto', over); await t.go(); assert.equal(read(t, '.env'), 'PORT=1\n'); assert.equal(read(t, 'src/.env.staging'), 'PORT=2\n'); assert.match(t.text(), /Also new in your folder: \.env, src\/\.env\.staging\. Keys belong in there, so never share them/);
  // The reviewer may clean up, and is told why the file is not in the diff. A task that only makes such a file works too.
  const c = await run('only the .env', 'edits', { T1: async (v, o) => { writeFileSync(join(o.cwd, '.env'), 'PORT=1\n'); return undefined; }, 'reviews T1': (v, o) => { assert.equal(readFileSync(join(o.cwd, '.env'), 'utf8'), 'PORT=1\n'); assert.match(o.prompt, /not in the diff: \.env\. They are in this copy/); return undefined; } }); await c.go(); assert.equal(read(c, '.env'), 'PORT=1\n'); assert.doesNotMatch(c.text(), /changed files while reviewing/);
  const f = await run('only the .env', 'auto', { T1: () => { writeFileSync(join(f.team.wt(f.team.run, 'T1'), '.env'), 'PORT=3\n'); return j({ status: 'done', summary: 'made it', verified: ['looked'], left_out: [], question: null }); } }); await f.go(); assert.equal(read(f, '.env'), 'PORT=3\n'); assert.equal(f.team.run.status, 'reported'); assert.doesNotMatch(f.text(), /No file had to change/);
  const y = await run('add the types and commit it', 'auto', over); put(y, '.env', 'mine\n'); await y.go(); assert.equal(read(y, '.env'), 'mine\n'); assert.match(y.text(), /The team also wrote \.env, but you have your own, and that stays\. Theirs is in /); assert.doesNotMatch(y.repo.g('ls-tree', '-r', '--name-only', 'HEAD'), /\.env/);
});
test('the commands trio wants to run can be refused, and new packages are mentioned', async () => {
  const files = { 'package.json': '{"scripts":{"test":"node -e 0"}}', 'package-lock.json': '{}' }, t = await run('x', 'edits', { T1: async (v, o) => { writeFileSync(join(o.cwd, 'package-lock.json'), '{"a":1}'); return undefined; } }, { 'trio runs these commands itself': 'n' }, { files }); await t.go();
  assert.equal(t.team.project.checks.length, 0); assert.match(t.text(), /Nothing is run\. \/checks sets commands/); assert.match(read(t, 'src/types.js'), /T1/); assert.match(t.text(), /Packages changed\. To get them here too: !npm install/);
});
test('work that an older trio held back: /finish offers your folder first', async () => {
  const t = await run('add the types and commit it', 'ask', {}, { 'to this branch?': 'n' }); await t.go(); assert.equal(existsSync(join(t.repo.dir, 'src/types.js')), false); assert.equal(t.team.waiting().length, 1); t.team.run.goal = 'add the types'; t.team.save(); let shown; t.host.choose = async (q, c) => { shown = c; return c[0].key; }; await t.team.reopen(); assert.equal(shown[0].key, 'f'); assert.ok(shown[0].best); assert.match(read(t, 'src/types.js'), /T1/); assert.equal(heads(t), t.before);
});
