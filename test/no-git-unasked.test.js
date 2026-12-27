// An AI may stage, commit or push only when your own words ask for it. Nobody is bothered with a question about it.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { j } from './helpers/fake-team.js';
import { make } from './helpers/shop.js';
import { server } from './helpers/finish.js';
const { Gate } = await import('../dist/core/gate.js'), { saving } = await import('../dist/core/risk.js'), { allowsGit, wish } = await import('../dist/engine/wish.js');
const read = (t, f) => readFileSync(join(t.repo.dir, f), 'utf8').replace(/\r\n/g, '\n'), put = (t, f, s) => writeFileSync(join(t.repo.dir, f), s), heads = (t) => t.repo.g('for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads').trim();

test('an AI that wants to add, commit or push unasked is told no, without a question to you', async () => {
  const cmds = ['git add -A', 'git add . && git commit -m "x"', 'git commit -am x', 'git push', 'git push -u origin main', 'git -C . add src', 'cd src && git add .', 'gh pr create --fill', 'gh repo create shop --public --push'];
  for (const mode of ['ask', 'edits', 'auto', 'yolo']) for (const where of ['chat', 'solo']) {
    let got = []; const tryAll = async (v, o) => { for (const command of cmds) got.push([command, await t.team.gate.request({ vendor: v, label: o.label, access: 'write', cwd: o.cwd, kind: 'command', title: command, command })]); return where === 'chat' ? { text: 'ok' } : undefined; };
    const t = await make({ chat: tryAll, T1: tryAll }, {}, { mode }); t.team.onItsOwn = true; const seen = []; t.host.approve = async (r) => { seen.push(r.command); return { allow: true }; };
    await t.team.start(() => (where === 'chat' ? t.team.chat('gpt', 'build the cart and save todos to a file') : t.team.solo('build the cart'))); assert.equal(got.length, cmds.length); for (const [c, r] of got) { assert.equal(r.allow, false, `${mode} ${where} ${c}`); assert.match(r.message, /has not asked for a commit, so nothing is added or committed\..*go on with your task/); } assert.deepEqual(seen, []);
  }
});
test('and when you asked for it in any words, or said yes to it, nothing stands in the way', async () => {
  const ask = async (words, before = '') => { let r; const t = await make({ chat: async (v, o) => { if (before && !r) { r = 1; return { text: before }; } r = await t.team.gate.request({ vendor: v, label: 'chat', access: 'write', cwd: o.cwd, kind: 'command', title: 'x', command: 'git add -A && git commit -m x' }); return { text: 'ok' }; } }, {}, { mode: 'auto' }); if (before) await t.team.chat('gpt', 'build it'); await t.team.chat('gpt', words); return r.allow; };
  for (const w of ['commit it', 'put this on github', 'make a PR', 'deploy it', 'save it in git please']) assert.equal(await ask(w), true, w);
  assert.equal(await ask('yes please', 'Done. Shall I commit this?'), true); assert.equal(await ask('no, not yet', 'Done. Shall I commit this?'), false); assert.equal(await ask('yes', 'Shall I add a test?'), false); assert.equal(await ask('fix the cart but do not commit'), false);
});
test('a yes to a commit is no yes to a push, and it counts once', async () => {
  // Each step: what the AI said before, what you write now, and whether a commit and a push go through.
  const steps = async (mode, list) => {
    let turn = 0, got = []; const t = await make({ chat: async (v, o) => { const one = async (command) => (await t.team.gate.request({ vendor: v, label: 'chat', access: 'write', cwd: o.cwd, kind: 'command', title: command, command })); const c = await one('git add -A && git commit -m x'), p = await one('git push'); got.push([c.allow, p.allow, p.message ?? '']); return { text: list[turn++].then ?? 'Done.' }; } }, {}, { mode });
    for (const [i, x] of list.entries()) { await t.team.chat('gpt', x.you); assert.deepEqual(got[i].slice(0, 2), x.ok, `${mode}, step ${i + 1}: ${x.you}`); } return got;
  };
  for (const mode of ['auto', 'yolo']) {
    const a = await steps(mode, [{ you: 'commit it', ok: [true, false], then: 'Committed.' }, { you: 'now fix the header', ok: [false, false], then: 'Fixed. Nothing was committed. If you want that, write: commit it.' }, { you: 'ok, now add a footer', ok: [false, false], then: 'Done. Shall I commit this?' }, { you: 'ok, but first make it blue', ok: [false, false], then: 'It is blue. Shall I commit this?' }, { you: 'yes, go ahead', ok: [true, false], then: 'Committed. Shall I push it too?' }, { you: 'yes', ok: [true, true], then: 'Pushed.' }, { you: 'thanks. add a test', ok: [false, false] }]);
    assert.match(a[0][2], /has not asked for a push, so nothing is pushed\..*write: commit and push it/);
    await steps(mode, [{ you: 'commit and push it', ok: [true, true] }]);
  }
  // The team at work: only your request and your messages count, and words about your product are not about git.
  for (const [i, goal] of ['Add push notifications', 'Add a publish button and a branch selector', 'merge the cells in the table', 'fix the script that runs git push', 'show the last commit in the footer', 'add a deploy page with a repository class'].entries()) {
    const mode = i % 2 ? 'auto' : 'yolo', got = [], t = await make({ T1: async (v, o) => { for (const command of ['git add -A && git commit -m x', 'git push']) got.push((await t.team.gate.request({ vendor: v, label: 'T1', access: 'write', cwd: o.cwd, kind: 'command', title: command, command })).allow); return undefined; } }, {}, { mode }); t.team.onItsOwn = true; server(t.repo); const before = heads(t); await t.team.start(() => t.team.solo(goal)); assert.deepEqual(got, [false, false], `${mode}: ${goal}`); assert.equal(heads(t), before, goal); assert.match(read(t, 'src/types.js'), /T1/);
  }
});
test('which words allow a commit, and which a push', () => {
  const yes = (list, push) => { for (const x of list) assert.equal(allowsGit([x], push), true, `${push ? 'push' : 'commit'}: ${x}`); }, no = (list, push) => { for (const x of list) assert.equal(allowsGit([x], push), false, `${push ? 'push' : 'commit'}: ${x}`); };
  yes(['commit it', 'commit the login fix', 'commit only src/a.js', 'please commit what we have', 'can you commit it?', 'Fix the header, then commit', 'save it in git', 'stage everything', 'resolve the merge conflicts', 'rebase on main', 'put it on a new branch', 'git commit -am x', 'run git add']); no(['commit it', 'commit the login fix', 'save it in git', 'put it on a new branch', 'commit it but do not push'], true);
  yes(['commit and push', 'push it', 'can you push it to github?', 'put this on github', 'make a PR', 'open a pull request', 'ship it', 'deploy it', 'go live', 'push the release branch', 'git push origin main', 'create a repo on github'], true); yes(['put this on github', 'make a PR', 'deploy it']);
  no(['add push notifications', 'fix the footer', 'do not commit', 'add a commit button', 'then commit the transaction', 'commit the order to the database', 'how do I commit?', 'add a merge sort', 'create a repository for users', 'the publish page is broken', 'get live prices']); no(['add push notifications', 'push the event to the queue', 'add a deploy script', 'send the data to the server', 'why did the push fail?'], true);
  assert.deepEqual(wish(['fix the script that runs git push']), {}); assert.equal(wish(['run git push']).push, true); assert.equal(wish(['ok, can you push it?']).push, true); assert.equal(wish(['why can you not push it?']).push, undefined);
});
test('words about your product are not about git: no permission for an AI, and no question at the end', async () => {
  const t = await make(), quiet = ['Create a new branch form', 'create a branch selector', 'make a branch report', 'Add fields: name, branch: text, city: text', 'Fields: name, branch: city/area', 'Staff can be moved to another branch', 'Show if the item is in stock in another branch', 'open a new branch page', 'Add a form to create a new branch', 'start a new branch wizard', 'list all branches of the bank', 'filter by branch', 'Create a page that posts to GitHub', 'create a PR dashboard', 'make a login with GitHub button', 'acquire the lock, do the work, then release it', 'release the lock', 'publish the site map', 'merge the branch records of both tables', 'merge the two lists', 'then stage the rollout per region', 'Send a push message to the main screen', 'create a repository for users', 'add a commit graph', 'deploy page with a table', 'show the git log on a page', 'create a pull request list'];
  for (const x of quiet) { assert.deepEqual([allowsGit([x]), allowsGit([x], true), t.team.wantsGit(x, [], 'main')], [false, false, false], x); }
  for (const x of ['Build a shop on a new branch', 'Create a new branch and commit', 'Add a cart, on branch feat/cart', 'on a new branch fix-login: fix the login', 'Fix it, then open a pull request', 'build it and commit', 'Add a cart and put it on github', 'use a separate branch', 'on the "fix-login" branch', 'put it on branch feat/x', 'then merge it to main', 'rebase on main', 'create a new branch for this feature']) assert.equal(t.team.wantsGit(x, [], 'main'), true, x);
  assert.equal(t.team.wantsGit('I am on branch develop. Fix the cart', [], 'develop'), false); assert.equal(t.team.wantsGit('Ask me before you commit', [], 'main'), true); assert.equal(allowsGit(['Ask me before you commit']), false);
});
/** Whole messages, as you type them. "does": the git commands the AI tries for each message, and what it says after that. */
async function talk(list, over = {}, before = () => {}) {
  let turn = -1; const got = [], t = await make({ manager: () => j({ route: 'direct', reply: '', brief: '', kind: 'other', why: '' }), chat: async (v, o) => { const x = list[turn], out = []; for (const command of x.does ?? []) out.push((await t.team.gate.request({ vendor: v, label: 'chat', access: 'write', cwd: o.cwd, kind: 'command', title: command, command })).allow); got[turn] = out; return { text: x.then ?? 'Done.' }; }, ...over }, {}, { mode: 'auto' });
  t.team.onItsOwn = true; await before(t); t.host.asked.length = 0; for (const x of list) { turn++; await t.team.start(() => (x.to ? t.team.chat(x.to, x.you) : t.team.message(x.you))); } return { ...t, got };
}
test('a request counts until it is done, also when the AI has to ask something first, and never for the next task', async () => {
  const add = 'git add -A', commit = 'git commit -m x', push = 'git push -u origin feat/x';
  const a = await talk([{ you: 'Commit my changes', does: [add], then: 'Which message should I use?' }, { you: 'login fix', does: [add, commit, push] }, { you: 'now fix the footer', does: [add, commit] }]); assert.deepEqual(a.got, [[true], [true, true, false], [false, false]]);
  const b = await talk([{ you: 'commit and push it', does: [add, commit], then: 'It is committed. What is the address of your repo?' }, { you: 'https://example.com/shop.git', does: [commit, push] }, { you: 'thanks, now a footer', does: [commit, push] }]); assert.deepEqual(b.got, [[true, true], [false, true], [false, false]]);
  const c = await talk([{ you: 'commit it', does: [], then: 'There is nothing to commit.' }, { you: 'ok, fix the footer', does: [add, commit] }]); assert.deepEqual(c.got[1], [false, false], 'it was no question, so it is over');
  let first = true; const d = await talk([{ you: 'Add a cart, commit and push' }, { to: 'claude', you: 'make the header blue', does: [add, commit, push] }], { manager: () => { const go = first; first = false; return j({ route: go ? 'solo' : 'direct', reply: '', brief: go ? 'a cart' : '', kind: 'other', why: '' }); } }, (t) => server(t.repo));
  assert.match(d.text(), /Committed \w+ to main and pushed/); assert.deepEqual(d.got[1], [false, false, false], 'the team did that commit, and the next task is a new one');
});
test('"commit it" is about what is in your folder now, not about an older task that still waits', async () => {
  const t = await talk([{ you: 'commit it', does: ['git add -A', 'git commit -m x'] }], {}, async (t) => {
    t.host.answers = { 'to this branch': 'n' }; await t.team.start(() => t.team.solo('an old task. Ask me before you commit')); assert.equal(t.team.waiting().length, 1); t.host.answers = {}; await t.team.start(() => t.team.solo('a new task'));
  });
  assert.deepEqual(t.host.asked, []); assert.deepEqual(t.got, [[true, true]]); assert.match(t.text(), /Older work of the team still waits: \/finish shows it/);
  // Without anything newer it is about the work that waits, as before.
  const w = await talk([{ you: 'commit it' }], {}, async (t) => { t.host.answers = { 'to this branch': 'n' }; await t.team.start(() => t.team.solo('a task. Ask me before you commit')); }); assert.deepEqual(w.got, []); assert.match(w.text(), /Committed \w+ to main/);
});
test('a commit and push with a new .env in the folder: you are asked, and the file is named', async () => {
  const t = await make({ chat: async (v, o) => { const command = 'git add -A && git commit -m x && git push -u origin main'; await t.team.gate.request({ vendor: v, label: 'chat', access: 'write', cwd: o.cwd, kind: 'command', title: command, command }); return { text: 'ok' }; } }, {}, { mode: 'auto' }), seen = []; server(t.repo); put(t, '.env', 'KEY=1\n'); t.host.approve = async (r, risk) => { seen.push(risk?.risky ?? ''); return { allow: false }; }; await t.team.chat('gpt', 'commit and push it to main'); assert.equal(seen.length, 1); assert.match(seen[0], /\.env/);
});
test('looking at git, and git in a throwaway folder of a test, is not touched by that rule', async () => {
  for (const c of ['git status', 'git diff', 'git log --oneline', 'echo "git add"', 'npm run commit-check', 'grep -rn "git push" .', 'git stash list']) assert.deepEqual(saving(c), [], c);
  const g = new Gate('auto', { approve: async () => ({ allow: true }) }); g.asked = () => false; const t = await make(), r = { vendor: 'gpt', label: 'T1', access: 'write', cwd: t.repo.dir, kind: 'command', title: 'x' }, tmp = join(t.repo.dir, '..', 'throwaway');
  assert.equal((await g.request({ ...r, command: `cd "${tmp}" && git init && git add . && git commit -m x` })).allow, true); assert.equal((await g.request({ ...r, command: `cd "${t.repo.dir}" && git add .` })).allow, false);
});
