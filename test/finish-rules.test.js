// What the last step never does: push without your word, ask about work that is done, lose half-written code, or let a key file through.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HOME } from './helpers/shop.js';
import { saved, shop } from './helpers/finish.js';
let t0;

test('without a word about pushing nothing leaves this computer, also when it goes to main', async () => {
  await Promise.all(['Commit it and merge to main.', 'Commit it and merge to main, but do not push.'].map(async (say) => {
    const t = await shop(`Build a shop on a new branch feat/here. ${say}`, { 'to this branch': 'n' }, 'auto'); assert.equal(t.srv.at('main'), t.start, say); assert.equal(t.srv.at('feat/here'), null, say);
    if (!t.host.asked.length) assert.equal(t.repo.g('rev-parse', 'main~1').trim(), t.start, t.text());
  }));
  const c = await shop('Build a shop on a new branch feat/card. Do not push.', { 'to this branch': 'm' }); assert.deepEqual(c.last().labels.slice(0, 2), ['Yes, commit, and do not push, as you said', 'Yes, commit, and also merge to main']);
  assert.equal(c.repo.g('rev-parse', 'main~1').trim(), c.start); assert.equal(c.srv.at('main'), c.start); assert.equal(c.srv.at('feat/card'), null);
});
test('finished work stops waiting once it is where it belongs, and "commit and push" is then about your new changes', async () => {
  const asks = async (t, what) => { const n = t.cards.length, b = await t.again({ 'to this branch': 'n' }); await b.team.start(() => b.team.message('commit and push')); assert.ok(b.log.length > 0, `${what}: the manager gets it`); assert.equal(t.cards.length, n, `${what}: no old question comes back`); };
  await Promise.all([async () => {
    const main = await shop('Build a shop, commit and push it', { 'to this branch': 'p' }); const m = await main.again({}); await m.team.start(() => m.team.reopen()); assert.match(m.said(), /No finished work is waiting/); await asks(main, 'pushed to main');
  }, async () => {
    const alone = await shop('Build a shop, commit and push it', { 'to this branch': 'p' }, 'edits', {}, false); const a = await alone.again({}); await a.team.start(() => a.team.reopen()); assert.match(a.said(), /No finished work is waiting/); await asks(alone, 'no server');
  }, async () => {
    const side = await shop('Build a shop on a new branch feat/side', { 'to this branch': 'p' }); await asks(side, 'pushed to its own branch'); assert.equal(side.srv.at('main'), side.start);
  }].map((f) => f()));
});
test('finishing a run with an open task keeps the half-written code of that task, and says where it is', async () => {
  const t = await shop('Build a shop, commit and push it', { 'to this branch': 'n' }), id = t.team.run.id, { file, run: r } = saved(id), copy = join(HOME, 'wt', id, 'T3');
  r.status = 'building'; r.tasks[2].status = 'working'; writeFileSync(file, JSON.stringify(r)); t.team.release?.(); t.repo.g('worktree', 'add', '-q', '-b', `trio/${id}/T3`, copy, `trio/${id}/main`); writeFileSync(join(copy, 'half.js'), 'half');
  const b = await t.again({ 'to this branch': 'p' }); await b.team.start(() => b.team.reopen(id)); assert.ok(t.srv.files('main').includes('src/cart.js'), b.said()); assert.equal(readFileSync(join(copy, 'half.js'), 'utf8'), 'half'); assert.match(b.said(), /kept: the unfinished code of T3 in /);
  assert.ok(!t.srv.files('main').includes('half.js')); assert.ok(!existsSync(join(HOME, 'wt', id, 'main')), 'what is finished is still cleaned up');
});
test('/merge warns about key files like the last question does, and does it when you say yes', async () => {
  const t = await shop('Build a shop, commit and push it', { 'What now with': 'n' }, 'edits', { T2: (v, o) => { writeFileSync(join(o.cwd, 'google-services.json'), '{}'); return undefined; } });
  const card = () => t.cards.filter((c) => /^Careful/.test(c.q)).at(-1);
  await t.team.merge(); assert.match(card().q, /google-services\.json/); assert.equal(card().best, 'n'); assert.equal(t.repo.g('rev-parse', 'HEAD').trim(), t.start, 'no means nothing happens');
  t.host.answers.Careful = 'y'; await t.team.merge(); assert.ok(existsSync(join(t.repo.dir, 'google-services.json')), t.text()); assert.equal(t.srv.at('main'), t.start, 'and nothing was pushed');
});
test('work never lands on your branch, even when a script switched the copy to it', async () => {
  const t = await shop('Build a shop, commit and push it', { 'to this branch': 'n' }, 'edits', { T2: (v, o) => { execFileSync('git', ['checkout', '-q', '-b', 'develop'], { cwd: o.cwd }); return undefined; } });
  assert.equal(t.repo.g('ls-tree', '-r', '--name-only', 'develop').includes('src/cart.js'), false); assert.match(t.last().body, /src\/cart\.js/);
});
test('in auto mode an engineer can push before the review, and trio adds the reviewed rest on top without a question', async () => {
  let early; const t = await shop('Build a shop on a new branch feat/early. When done, commit and push it.', {}, 'auto', { T2: (v, o) => { const g = (...a) => execFileSync('git', ['-c', 'user.name=e', '-c', 'user.email=e@e', ...a], { cwd: o.cwd, stdio: 'pipe', encoding: 'utf8' }); g('checkout', '-q', '-b', 'feat/early'); writeFileSync(join(o.cwd, 'first.js'), '1'); g('add', '-A'); g('commit', '-qm', 'First part'); g('push', '-q', 'origin', 'feat/early'); early = g('rev-parse', 'HEAD').trim(); return undefined; } });
  assert.deepEqual(t.host.asked, [], t.text()); assert.equal(t.repo.g('rev-parse', 'feat/early^').trim(), early); assert.equal(t.srv.at('feat/early'), t.repo.g('rev-parse', 'feat/early').trim()); for (const f of ['first.js', 'src/cart.js', 'src/pay.js']) assert.ok(t.srv.files('feat/early').includes(f), f); assert.equal(t.srv.at('main'), t.start);
  const d = (command) => t.team.gate.decide({ vendor: 'gpt', label: 'T1', kind: 'command', command, cwd: join(HOME, 'wt', t.team.run.id, 'T1'), access: 'write', title: 'x' }).d; assert.equal(d('git push origin feat/early'), 'allow'); assert.equal(d('git push origin HEAD:main'), 'ask', 'your own words count');
});
test('"commit and push on a new branch" pushes it there without a question, and never to main', async () => {
  const [a, b, c] = await Promise.all(['Build a shop. Then commit and push on a new branch feat/sum.', 'Build a shop, commit and push on a new branch', 'Build a shop. Commit and push, but not to main'].map((say) => shop(say, {}, 'auto')));
  for (const [t, name] of [[a, 'feat/sum'], [b, 'shop'], [c, 'shop']]) { assert.equal(t.srv.at('main'), t.start, t.text()); assert.ok(t.srv.at(name), `${name}: ${t.text()}`); assert.equal(t.srv.at(name), t.repo.g('rev-parse', name).trim()); assert.equal(t.repo.g('rev-parse', 'main').trim(), t.start); assert.equal(t.host.asked.length, 0, t.text()); }
  const { freshName } = await import('../dist/engine/finish.js'), { Git } = await import('../dist/core/git.js'), name = (title) => freshName(new Git(b.repo.dir), { id: '1-2', plan: { title } });
  assert.equal(await name('Shop'), 'shop-2', 'a name in use is not taken'); assert.equal(await name('Añadir: suma & "descuento"!'), 'anadir-suma-descuento'); assert.equal(await name('日本'), 'work-1-2');
  assert.equal(await freshName(new Git(b.repo.dir), { id: '1-2', message: 'Add sum(list) with tests\n\nMore', plan: { title: 'Add a function sum(list) in sum.js' } }), 'add-sum-list-with-tests'); const long = await name('Add a very long title about carts and discounts and also about payments'); assert.ok(long.length <= 48 && !long.endsWith('-'), long);
});
test('a branch you ruled out never moves, also when your sentence names it', async () => {
  const go = (say, on = 'main', answers = {}) => { let was; return shop(say, answers, 'auto', {}, true, (team) => { const g = (...a) => execFileSync('git', a, { cwd: team.root, encoding: 'utf8', stdio: 'pipe' }).trim(); if (on !== 'main') { g('checkout', '-q', '-b', on); g('push', '-q', '-u', 'origin', on); } was = g('rev-parse', 'HEAD'); }).then((t) => ({ ...t, was })); };
  const own = await Promise.all([go("Build a shop. Commit and push on a new branch. Don't push to main."), go("Build a shop, don't push to main, push to a new branch and commit"), go('Build a shop. Commit and push, but not to develop', 'develop')]);
  for (const t of own) { assert.equal(t.srv.at('main'), t.start, t.text()); assert.ok(t.srv.at('shop'), t.text()); assert.equal(t.host.asked.length, 0, t.text()); } assert.equal(own[2].srv.at('develop'), own[2].was); assert.equal(own[2].repo.g('rev-parse', 'develop').trim(), own[2].was);
  const named = await go('Build a shop. Never commit or push to main. Commit and push on branch feat/x'); assert.equal(named.srv.at('main'), named.start); assert.ok(named.srv.at('feat/x'), named.text());
  // Named as the place to go and ruled out in one text: that is a question for you, and the ruled out branch is not what trio offers.
  const both = await go('Build a shop. Commit and push on branch feat/y. Never push to feat/y', 'main', { 'to this branch': 'n' }); assert.equal(both.srv.at('feat/y'), null); assert.match(both.last().body, /Branch +shop .*"feat\/y" and also rule it out/);
});
test('"do not forget to push" goes where you said, and an unclear branch is a question, never main', async () => {
  const [a, b, c] = await Promise.all([shop("Build a shop. Don't forget to push it to feat/x.", {}, 'auto'), shop("Build a shop. Don't forget to create a new branch, commit and push.", {}, 'auto'), shop('Build a shop. Make sure it all gets committed and pushed over to feat/odd-one, then commit and push', { 'to this branch': 'n' }, 'auto')]);
  for (const [t, name] of [[a, 'feat/x'], [b, 'shop']]) { assert.equal(t.srv.at('main'), t.start, t.text()); assert.ok(t.srv.at(name), t.text()); assert.equal(t.host.asked.length, 0, t.text()); }
  assert.equal(c.srv.at('main'), c.start, c.text()); assert.match(c.last().body, /Branch +main.*Is this the right one\? Your words speak of another branch/);
});
test('a push that the server refuses is tried again on the same new branch', async () => {
  let hook; const t = await shop('Build a shop, then commit and push on a new branch', {}, 'auto', {}, true, (team) => { hook = join(team.root, '.git', 'hooks', 'pre-push'); mkdirSync(join(team.root, '.git', 'hooks'), { recursive: true }); writeFileSync(hook, '#!/bin/sh\necho "not today" >&2\nexit 1\n'); chmodSync(hook, 0o755); });
  assert.match(t.text(), /not today/); assert.equal(t.srv.at('shop'), null); const at = t.repo.g('rev-parse', 'shop').trim(); rmSync(hook);
  const b = await t.again({ 'to this branch': 'p' }); await b.team.start(() => b.team.reopen('')); assert.equal(t.srv.at('shop'), at, b.said()); assert.equal(t.srv.at('shop-2'), null); assert.doesNotMatch(t.repo.g('branch'), /shop-2/);
});
test('a key file never leaves with a push by the team, not even when you asked for the push', async () => {
  const asked = []; let codes; const t = await shop('Build a shop on a new branch feat/leak, then commit and push it', { 'What now with': 'n', 'to this branch': 'n' }, 'auto', { T2: async (v, o) => {
    writeFileSync(join(o.cwd, 'google-services.json'), '{}'); const approve = t0.host.approve; t0.host.approve = async (r, x) => { asked.push([r.command, x.risky, x.canRemember]); return { allow: false }; };
    const go = async (command) => { const a = await t0.gate.request({ vendor: v, label: 'T2', kind: 'command', command, cwd: o.cwd, access: 'write', title: command }); if (a.allow) execFileSync('git', ['-c', 'user.name=e', '-c', 'user.email=e@e', ...command.slice(4).split(' ')], { cwd: o.cwd, stdio: 'pipe' }); return a.allow; };
    codes = [await go('git push origin HEAD:feat/clean')]; const both = await t0.gate.request({ vendor: v, label: 'T2', kind: 'command', command: 'git add -A && git commit -m x && git push origin HEAD:feat/leak', cwd: o.cwd, access: 'write', title: 'x' }); codes.push(both.allow);
    codes.push(await go('git add -A'), await go('git commit -qm x'), await go('git push origin HEAD:feat/leak')); t0.host.approve = approve; return undefined; } }, true, (team) => { t0 = team; });
  assert.deepEqual(codes, [true, false, true, true, false], t.text()); assert.equal(asked.length, 2); for (const [, why, keep] of asked) { assert.match(why, /may be a key or login: google-services\.json/); assert.equal(keep, false, 'never remembered'); }
  assert.equal(t.srv.at('feat/leak'), null); assert.ok(t.srv.at('feat/clean'));
});
test('a key file is found however the push is written, and a normal push is not held up', async () => {
  const { Git } = await import('../dist/core/git.js'), { leaks } = await import('../dist/engine/finish.js'), { tempRepo } = await import('./helpers/fake-team.js'), r = tempRepo({ 'a.js': '1\n', '.npmrc': 'save-exact=true\n', '.env.example': 'KEY=\n' }), at = r.dir.replace(/\\/g, '/');
  const find = (command, cwd = r.dir) => leaks(new Git(r.dir), cwd, command), put = (f, text = 'A=1\n') => writeFileSync(join(r.dir, f), text), none = async (...all) => { for (const c of all) assert.deepEqual(await find(c), [], c); }, one = async (f, ...all) => { for (const c of all) assert.deepEqual(await find(c), [f], c); };
  await none('git push origin main', 'git push -u origin HEAD:feat/x', 'gh pr create --title "x" --body "y"', 'git push --all origin');
  put('.env'); mkdirSync(join(r.dir, 'app')); put('app/google-services.json', '{}'); await none('git push origin main', 'git add a.js && git commit -m x && git push');
  await one('app/google-services.json', 'git add app && git commit -m x && git push', 'git add ./app/google-services.json; git commit -m x; git push', 'git add app\\google-services.json; git commit -m x; git push'); await one('.env', 'git add .env && git commit -m x && git push', 'git add ".env" && git commit -m x && git push');
  for (const c of ['git add -A && git commit -m x && git push', 'git add . ; git commit -m "x" ; git push origin HEAD', 'git add --all && git commit -qm x && git push', 'git add * && git commit -m x && git push']) assert.deepEqual((await find(c)).sort(), ['.env', 'app/google-services.json'], c);
  put('.gitignore', '.env\napp/\n'); await none('git add -A && git commit -m x && git push'); r.g('add', '-A'); r.g('commit', '-qm', 'ok'); r.g('checkout', '-q', '-b', 'other'); put('my.key'); r.g('add', '-A'); r.g('commit', '-qm', 'k'); const hash = r.g('rev-parse', 'HEAD').trim(); r.g('tag', 'v1'); r.g('checkout', '-q', 'main');
  await none('git push origin main', 'git push'); const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
  await one('my.key', 'git push origin other', 'git push origin +other:feat/y', 'git push origin refs/heads/other', 'git push --all origin', 'git push origin v1', 'git push --tags', `git push origin ${hash}:refs/heads/z`, `git push origin ${hash.slice(0, 8)}:refs/heads/z`, `git commit -m "${long}" && git push origin other`);
  const plain = mkdtempSync(join(tmpdir(), 'trio-plain-')); assert.deepEqual(await find(`cd "${at}" && git push origin other`, plain), ['my.key']); assert.deepEqual(await find(`git -C "${at}" push origin other`, plain), ['my.key']); await assert.rejects(find('git push origin other', plain));
});
test('a task that only looks may switch its copy to one of your branches, and your branch stays where it is', async () => {
  const { Git } = await import('../dist/core/git.js'), { tempRepo } = await import('./helpers/fake-team.js'), r = tempRepo({ a: '1' }), rev = (n) => r.g('rev-parse', n).trim(), base = rev('HEAD'), dir = join(HOME, 'wt', 'look-1', 'T1'), git = new Git(r.dir);
  r.g('checkout', '-q', '-b', 'develop'); writeFileSync(join(r.dir, 'mine.txt'), 'mine'); r.g('add', '-A'); r.g('commit', '-qm', 'my own work'); const mine = rev('HEAD'); r.g('checkout', '-q', 'main'); r.g('branch', 'trio/look-1/main', base);
  await git.addWorktree(dir, 'trio/look-1/T1', base); execFileSync('git', ['checkout', '-q', 'develop'], { cwd: dir }); writeFileSync(join(dir, 'note.txt'), 'x');
  assert.equal(await git.takeBack(dir, 'trio/look-1/main', 'trio/look-1/T1'), true); assert.equal(rev('develop'), mine, 'your branch did not move'); assert.equal(rev('trio/look-1/T1'), base); assert.deepEqual([existsSync(join(dir, 'mine.txt')), existsSync(join(dir, 'note.txt')), existsSync(join(dir, 'a'))], [false, false, true]);
});
test('the team is told who commits at the end, and an AI you talk to directly is not', async () => {
  const P = await import('../dist/engine/prompts.js'); assert.match(P.TEAM, /After the final review trio puts the reviewed files into the user's folder\. When the user asked for a commit or a push, trio does that too/); assert.match(P.CHARTER, /Never run git add, git commit or git push unless they ask for it/); assert.match(P.TEAM, /just run it/); assert.doesNotMatch(P.chat('push it', true, []), /After the final review trio/); assert.doesNotMatch(P.CHARTER, /After the final review trio/);
  assert.match(P.closing({ goal: 'x', notes: [] }, '', '', ''), /say nothing about committing, pushing or the branch[\s\S]*"commit":"the commit message"/);
});
