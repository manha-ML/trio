// The last step. trio's own program makes one clean commit of the reviewed files and pushes it after your yes. No AI does.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { tempHome, tempRepo } from './helpers/fake-team.js';
tempHome();
const { Git } = await import('../dist/core/git.js'), { forbidden, land, look } = await import('../dist/engine/finish.js');
const { branchIn } = await import('../dist/engine/wish.js');
const PUSH = { push: true, main: false }, MAIN = { push: true, main: true }, HERE = { push: false, main: true };

/** An empty server, which is a folder here. */
function server(repo) {
  const dir = mkdtempSync(join(tmpdir(), 'trio-server-')), g = (...a) => execFileSync('git', ['--git-dir', dir, ...a], { encoding: 'utf8', stdio: 'pipe' }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', dir]); repo.g('remote', 'add', 'origin', dir);
  return { dir, at: (b) => { try { return g('rev-parse', '-q', '--verify', `refs/heads/${b}`); } catch { return null; } }, files: (b) => g('ls-tree', '-r', '--name-only', b).split('\n') };
}
/** Someone else pushes to the server, and this folder does not know. */
function someoneElse(srv, branch) {
  const dir = mkdtempSync(join(tmpdir(), 'trio-other-')), g = (...a) => execFileSync('git', ['-c', 'user.name=o', '-c', 'user.email=o@o', ...a], { cwd: dir, stdio: 'pipe', encoding: 'utf8' });
  g('clone', '-q', srv.dir, '.'); g('checkout', '-q', '-B', branch); writeFileSync(join(dir, 'theirs.txt'), 'x'); g('add', '-A'); g('commit', '-qm', 'theirs'); g('push', '-q', 'origin', branch); return srv.at(branch);
}
/** Reviewed work, made of two commits as the team leaves it, without a team. */
function work(goal = 'Build a shop', files = { 'src/cart.js': 'cart\n', 'src/pay.js': 'pay\n' }) {
  const repo = tempRepo({ 'README.md': 'x\n' }), srv = server(repo), rev = (n) => repo.g('rev-parse', n).trim(), base = rev('HEAD'); repo.g('push', '-q', 'origin', 'main'); repo.g('checkout', '-q', '-b', 'trio/0101-ab/main');
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(repo.dir, f)), { recursive: true }); writeFileSync(join(repo.dir, f), text); repo.g('add', '-f', '-A'); repo.g('commit', '-qm', `T: ${f}`); }
  const reviewed = rev('HEAD'); repo.g('checkout', '-q', 'main');
  const run = { id: '0101-ab', goal, notes: [], base, startBranch: 'main', status: 'ready', plan: { title: 'Shop' }, message: 'Add a cart and a way to pay', reviewed, tasks: [] }, git = new Git(repo.dir);
  return { repo, srv, rev, base, reviewed, run, git, look: () => look(git, run), land: async (how, last) => land(git, run, last ?? await look(git, run), how, (l) => { run.done = { branch: (last?.branch ?? branchIn(goal) ?? 'main'), commit: l.commit, pushed: l.pushed, main: l.main, server: true, at: '' }; }) };
}

describe('the last step', { concurrency: 3 }, () => {
test('one clean commit with exactly the reviewed files goes to the branch the work order names', async () => {
  const t = work('Build a shop.\nBRANCH: feat/shop-1'), last = await t.look();
  assert.deepEqual([last.branch, last.named, last.fresh, last.message, last.main, last.refused, last.stop], ['feat/shop-1', 'you', true, 'Add a cart and a way to pay', { name: 'main', not: '', done: false }, [], '']); assert.match(last.stat, /src\/cart\.js/); assert.equal(last.server.url, t.srv.dir);
  writeFileSync(join(t.repo.dir, 'mine.txt'), 'my own open work\n'); const l = await t.land(PUSH, last);
  assert.deepEqual(l.problems, []); assert.equal(t.srv.at('feat/shop-1'), l.commit); assert.equal(t.rev('feat/shop-1'), l.commit); assert.equal(t.rev(`${l.commit}^`), t.base, 'on top of the start'); assert.equal(t.rev(`${l.commit}^{tree}`), t.rev(`${t.reviewed}^{tree}`), 'exactly the reviewed files');
  assert.equal(t.repo.g('log', '--format=%s', `${t.base}..feat/shop-1`).trim(), 'Add a cart and a way to pay'); assert.equal(t.repo.g('config', 'branch.feat/shop-1.merge').trim(), 'refs/heads/feat/shop-1');
  assert.equal(t.srv.at('main'), t.base, 'main stays'); assert.equal(t.rev('main'), t.base); assert.equal(t.repo.g('branch', '--show-current').trim(), 'main'); assert.ok(!existsSync(join(t.repo.dir, 'src/cart.js')), 'your folder stays as it is');
  const again = await t.look(); assert.equal(again.sent, true); assert.equal(again.commit, l.commit); const m = await t.land(MAIN, again); assert.deepEqual(m.problems, []); assert.equal(m.commit, l.commit, 'no second commit'); assert.equal(t.srv.at('main'), l.commit); assert.equal(t.rev('main'), l.commit); assert.ok(existsSync(join(t.repo.dir, 'src/cart.js')) && existsSync(join(t.repo.dir, 'mine.txt')));
});
test('when the team pushed before the review, the last commit goes on top of that, and work that is there already is not committed again', async () => {
  const t = work('Build it on branch feat/shop'), first = t.rev(`${t.reviewed}~1`); t.repo.g('push', '-q', 'origin', `${first}:refs/heads/feat/shop`); const last = await t.look(); assert.deepEqual([last.stop, last.start, last.ahead, last.sent], ['', first, 1, false]);
  const l = await t.land(PUSH, last); assert.deepEqual(l.problems, []); assert.equal(t.rev(`${l.commit}^`), first); assert.equal(t.rev(`${l.commit}^{tree}`), t.rev(`${t.reviewed}^{tree}`)); assert.equal(t.srv.at('feat/shop'), l.commit); assert.equal((await t.look()).commit, l.commit);
  const all = work('Build it on branch feat/shop'); all.repo.g('push', '-q', 'origin', `${all.reviewed}:refs/heads/feat/shop`); const there = await all.look(); assert.deepEqual([there.stop, there.sent, there.commit], ['', true, all.reviewed]); const done = await all.land(PUSH, there); assert.deepEqual([done.commit, done.pushed, done.problems], [all.reviewed, true, []]);
});
test('a branch that holds only steps in between by trio gets the one clean commit, and one with your own commit is never moved back', async () => {
  const t = work('Build it on branch feat/shop'), step = t.repo.g('commit-tree', `${t.reviewed}~1^{tree}`, '-p', t.base, '-m', 'T1: Types\n\nTrio-Built-By: Claude').trim(), top = t.repo.g('commit-tree', `${t.reviewed}^{tree}`, '-p', step, '-m', 'T2: Cart\n\nTrio-Built-By: GPT').trim();
  t.repo.g('branch', '-f', 'trio/0101-ab/main', top); t.run.reviewed = top; t.repo.g('branch', 'feat/shop', step); const l = await t.land(PUSH); assert.deepEqual(l.problems, []); assert.equal(t.rev('feat/shop^'), t.base, 'one clean commit'); assert.equal(t.srv.at('feat/shop'), l.commit);
  const o = work('Build it on branch feat/shop'), mine = o.rev(`${o.reviewed}~1`); o.repo.g('branch', 'feat/shop', mine); const r = await o.land(PUSH); assert.equal(o.rev(`${r.commit}^`), mine, 'a commit without the mark of trio stays'); assert.equal(o.srv.at('feat/shop'), r.commit);
});
test('main without a push stays on this computer', async () => {
  const t = work('Build it on branch feat/shop'), l = await t.land(HERE); assert.deepEqual([l.problems, l.pushed, l.main], [[], false, true]); assert.equal(t.rev('main'), l.commit); assert.equal(t.srv.at('main'), t.base); assert.equal(t.srv.at('feat/shop'), null);
});
test('main only moves forward: when someone else pushed to it, neither branch goes out, and nothing is ever forced', async () => {
  const t = work('Build it on branch feat/shop'), theirs = someoneElse(t.srv, 'main'), l = await t.land(MAIN);
  assert.equal(l.pushed, false); assert.match(l.problems.join(), /neither branch went there[\s\S]*Your commit is safe in "feat\/shop"\. origin has commits you do not have yet/); assert.equal(t.srv.at('main'), theirs); assert.equal(t.srv.at('feat/shop'), null); assert.equal(t.rev('main'), t.base); assert.equal(t.rev('feat/shop'), l.commit);
  t.repo.g('fetch', '-q'); const now = await t.look(); assert.match(now.main.not, /cannot be fast-forwarded/); const p = await t.land(PUSH, now); assert.deepEqual(p.problems, []); assert.equal(t.srv.at('feat/shop'), l.commit); assert.equal(t.srv.at('main'), theirs);
});
test('a branch someone else pushed to in the meantime is never overwritten', async () => {
  const b = work('Build it on branch feat/shop'), other = someoneElse(b.srv, 'feat/shop'), r = await b.land(PUSH); assert.equal(r.pushed, false); assert.equal(b.srv.at('feat/shop'), other); b.repo.g('fetch', '-q'); assert.match((await b.look()).stop, /on origin has other commits by now/);
});
test('a branch with other commits is left alone, and your own open changes are never overwritten', async () => {
  const t = work('Build it on branch feat/shop'); t.repo.g('checkout', '-q', '-b', 'feat/shop'); writeFileSync(join(t.repo.dir, 'x.txt'), 'x'); t.repo.g('add', '-A'); t.repo.g('commit', '-qm', 'mine'); const mine = t.rev('HEAD'); t.repo.g('checkout', '-q', 'main');
  const last = await t.look(); assert.match(last.stop, /"feat\/shop" has other commits by now/); await assert.rejects(t.land(PUSH, last), /Nothing was committed or pushed/); assert.equal(t.rev('feat/shop'), mine); assert.equal(t.srv.at('feat/shop'), null);
  const o = work(); mkdirSync(join(o.repo.dir, 'src')); writeFileSync(join(o.repo.dir, 'src/cart.js'), 'my own cart\n'); await assert.rejects(o.land(PUSH), /Nothing was committed or pushed/); assert.equal(o.rev('main'), o.base); assert.equal(o.srv.at('main'), o.base); assert.equal(readFileSync(join(o.repo.dir, 'src/cart.js'), 'utf8'), 'my own cart\n');
  const c = work(); c.repo.g('checkout', '-q', 'trio/0101-ab/main'); writeFileSync(join(c.repo.dir, 'late.js'), 'x'); c.repo.g('add', '-A'); c.repo.g('commit', '-qm', 'late'); c.repo.g('checkout', '-q', 'main'); assert.match((await c.look()).stop, /changed after the final review/);
});
test('keys, .env, token and google-services.json files are refused, also in your own earlier commits', async () => {
  for (const f of ['.env', 'app/.env.local', 'google-services.json', 'app/google-services-dev.json', 'GoogleService-Info.plist', 'key.pem', 'certs/server.key', 'id_rsa', 'token.json', 'bot_token.txt', 'api-key.txt', '.token', 'release.jks', 'service-account.json', 'test/fixtures/a.pem']) assert.ok(forbidden(f), f);
  for (const f of ['.env.example', 'src/token.ts', 'src/tokenizer.js', 'design/tokens.json', 'src/keyboard.ts', 'docs/api-keys.md', 'src/env.ts', 'package.json', 'color.tokens.json']) assert.ok(!forbidden(f), f);
  assert.deepEqual((await work('x', { 'src/a.js': 'a', 'app/google-services.json': '{}' }).look()).refused, ['app/google-services.json']);
  const old = work('x', { 'src/a.js': 'a' }); assert.deepEqual((await old.look()).refused, []);
  const mine = tempRepo({ 'a.txt': 'a' }), srv = server(mine); mine.g('push', '-q', 'origin', 'main'); writeFileSync(join(mine.dir, '.env'), 'A=1'); mine.g('add', '-f', '-A'); mine.g('commit', '-qm', 'oops'); mine.g('branch', 'trio/0101-ab/main');
  const last = await look(new Git(mine.dir), { id: '0101-ab', goal: 'x', notes: [], base: mine.g('rev-parse', 'HEAD').trim(), startBranch: 'main', tasks: [], plan: { title: 't' } }); assert.equal(last.along, 1); assert.match(last.refused[0], /^\.env \(in an earlier commit of yours/); assert.equal(srv.files('main').join(), 'a.txt');
  assert.deepEqual((await work('x', { 'src/conf.js': `const k = "${'gh'}p_${'a1B2'.repeat(9)}";\n` }).look()).keys, ['src/conf.js']);
});
test('your hooks run on a push, and one that says no stops it', async () => {
  const t = work('on branch feat/shop'), hook = join(t.repo.dir, '.git', 'hooks', 'pre-push'); mkdirSync(dirname(hook), { recursive: true }); writeFileSync(hook, '#!/bin/sh\necho "not on a Friday" >&2\nexit 1\n'); chmodSync(hook, 0o755);
  const l = await t.land(PUSH); assert.equal(l.pushed, false); assert.match(l.problems.join(), /not on a Friday/); assert.equal(t.srv.at('feat/shop'), null); assert.equal(t.rev('feat/shop'), l.commit);
});
});
test('many work copies can be made and removed at the same moment', async () => {
  const repo = tempRepo({ a: 'a' }), git = new Git(repo.dir), base = repo.g('rev-parse', 'HEAD').trim(), at = (i) => join(mkdtempSync(join(tmpdir(), 'trio-copy-')), `T${i}`), dirs = [1, 2, 3, 4, 5].map(at);
  await Promise.all(dirs.map((d, i) => new Git(repo.dir).addWorktree(d, `trio/x/T${i}`, base))); assert.ok(dirs.every((d) => existsSync(join(d, 'a')))); await Promise.all([...dirs.slice(0, 3).map((d) => git.removeWorktree(d)), git.addDetached(at(9), base), git.addWorktree(at(8), 'trio/x/T8', base)]);
  assert.equal(repo.g('worktree', 'list').trim().split('\n').length, 5);
});
