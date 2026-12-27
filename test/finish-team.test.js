// The last question in whole team runs: what it shows, what auto mode does by itself, and work from an earlier run.
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { saved, shop } from './helpers/finish.js';

test('after the review trio shows what goes where and asks, and "no" keeps everything for later', async () => {
  const t = await shop('Build a shop on a new branch feat/shop', { 'to this branch': 'n' }), c = t.last();
  assert.equal(c.q, 'Commit and push to this branch?'); assert.deepEqual(c.keys, ['p', 'm', 'f', 'n', 'w']); assert.equal(c.best, 'p'); assert.deepEqual(c.labels.slice(0, 4), ['Yes, commit and push', 'Yes, commit and push, and also merge to main', 'No commit, only put the files into my folder', 'No, keep the work and do nothing']);
  for (const line of [/^Repo +trio-\S* \(.*trio-server-/m, /^Branch +feat\/shop \(new, on top of [0-9a-f]{7}\)$/m, /^Message +\S/m, /^Tests +\S/m, /src\/cart\.js +\| 1 \+/, /3 files changed/]) assert.match(c.body, line);
  assert.equal(t.srv.at('feat/shop'), null); assert.equal(t.repo.g('branch', '--list', 'feat/*').trim(), ''); assert.match(t.text(), /Nothing was committed\. The work is kept: \/finish asks again/);
  const b = await t.again({ 'to this branch': 'm' }); await b.team.start(() => b.team.reopen()); assert.equal(b.log.length, 0, 'no AI takes part'); assert.equal(t.srv.at('main'), t.srv.at('feat/shop')); assert.equal(t.repo.g('rev-parse', 'main~1').trim(), t.start); assert.ok(existsSync(join(t.repo.dir, 'src/cart.js'))); assert.match(b.said(), /Committed [0-9a-f]{7} to feat\/shop and main and pushed to origin/);
  const d = await t.again({}); await d.team.start(() => d.team.reopen()); assert.match(d.said(), /No finished work is waiting/);
});
test('a run that stopped with one task open can be opened again: the checks run, nobody works, and the open task is named', async () => {
  const t = await shop('Build a shop, commit and push it', { 'to this branch': 'n' }), id = t.team.run.id, { file, run: r } = saved(id);
  r.status = 'building'; r.tasks[2].status = 'working'; r.goal = `As we said${"\n\nManager's work order:\n"}Commit and push only fix/cart.`; delete r.reviewed; delete r.checked; delete r.message; writeFileSync(file, JSON.stringify(r)); t.team.release?.();
  const b = await t.again({ 'to this branch': 'p' }, 'auto'); await assert.rejects(b.team.reopen('9999-xx'), /No work with the number "9999-xx" is waiting here\. Waiting: /); await b.team.start(() => b.team.reopen(id)); const c = t.last();
  assert.equal(b.log.length, 0); assert.match(c.body, /^Not done T3 Pay$/m); assert.match(c.body, /^Branch +fix\/cart .*named in the work order$/m); assert.match(c.body, /^Message +Shop$/m); assert.equal(c.best, 'n'); assert.equal(t.srv.at('fix/cart'), t.repo.g('rev-parse', 'fix/cart').trim(), b.said()); assert.equal(t.srv.at('main'), t.start);
});
test('in auto mode your own words are the yes: commit, push, main. When you said nothing, the files are in your folder and nobody asks', async () => {
  const both = await shop('Build a shop. When done, commit and push it.', {}, 'auto'); assert.deepEqual(both.host.asked, []); assert.equal(both.srv.at('main'), both.repo.g('rev-parse', 'HEAD').trim()); assert.ok(both.srv.files('main').includes('src/cart.js'));
  const quiet = await shop('Build a shop with push notifications', {}, 'auto'); assert.deepEqual(quiet.host.asked, []); assert.equal(quiet.srv.at('main'), quiet.start); assert.equal(quiet.repo.g('rev-parse', 'HEAD').trim(), quiet.start); assert.ok(existsSync(join(quiet.repo.dir, 'src/cart.js')));
  const none = await shop('Build a shop. Ask me before you commit it', { 'to this branch': 'n' }, 'auto'); assert.equal(none.host.asked.length, 1); assert.equal(none.srv.at('main'), none.start);
  // The work waits. Your next words are enough, and no AI is asked about them.
  const turns = none.log.length; await none.team.start(() => none.team.message('ok, commit and push to feat/late')); assert.equal(none.log.length, turns); assert.ok(none.srv.files('feat/late').includes('src/cart.js')); assert.equal(none.srv.at('main'), none.start);
});
test('a branch, a message or a change in your own words, and a key file never goes out without a yes to exactly that', async () => {
  let n = 0; const t = await shop('Build a shop, commit and push it', { 'Your own answer': () => (n === 1 ? 'branch: feat/named' : 'message: My words'), 'to this branch': () => (n++ < 2 ? 'w' : 'p') }); assert.equal(t.repo.g('log', '-1', '--format=%s', 'feat/named').trim(), 'My words', t.text()); assert.ok(t.srv.at('feat/named'));
  const bad = await shop('Build a shop, commit and push it', { 'What now with': 'n' }, 'auto', { T2: (v, o) => { writeFileSync(join(o.cwd, 'google-services.json'), '{}'); return undefined; } }); const c = bad.last(); assert.deepEqual(c.keys, ['n', 'h', 'p', 'f', 'w']); assert.equal(c.best, 'n'); assert.match(c.body, /^Careful[\s\S]*- google-services\.json[\s\S]*You decide/); assert.equal(bad.srv.at('main'), bad.start);
  // You decide: only on this computer, or out with it.
  const here = await bad.again({ 'What now with': 'h' }); await here.team.start(() => here.team.reopen()); assert.ok(bad.repo.g('ls-tree', '--name-only', 'main').includes('google-services.json'), here.said()); assert.equal(bad.srv.at('main'), bad.start);
  const out = await bad.again({ 'What now with': 'p' }); await out.team.start(() => out.team.reopen()); assert.ok(bad.srv.files('main').includes('google-services.json'), out.said());
});
test('without a server trio only commits, and /undo takes a single commit and a merge back out', async () => {
  const t = await shop('Build a shop, commit and push it', { 'to this branch': 'p', Undo: 'y' }, 'edits', {}, false); assert.equal(t.last().q, 'Commit to this branch?'); assert.deepEqual(t.last().keys, ['p', 'f', 'n', 'w']); assert.ok(existsSync(join(t.repo.dir, 'src/cart.js'))); await t.team.start(() => t.team.undo()); assert.equal(t.repo.g('rev-parse', 'HEAD').trim(), t.start);
  const m = await shop('Build a shop, commit and push it', { 'to this branch': 'n', Undo: 'y' }, 'edits', {}, false); await m.team.start(() => m.team.merge()); assert.match(m.text(), /Merged into main/); writeFileSync(join(m.repo.dir, 'later.txt'), 'x'); m.repo.g('add', '-A'); m.repo.g('commit', '-qm', 'later'); await m.team.start(() => m.team.undo()); assert.ok(!existsSync(join(m.repo.dir, 'src/cart.js'))); assert.ok(existsSync(join(m.repo.dir, 'later.txt')));
});
