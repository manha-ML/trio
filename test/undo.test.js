import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FakeAgent, ScriptHost, tempRepo } from './helpers/fake-team.js';
import { DEFAULTS, Team, V, brain, make } from './helpers/shop.js';

/** Merge one run, then start trio again, so /undo has to find the merge on disk. */
async function merged(answer = 'y') {
  const t = await make({}, { 'to this branch': 'p' });
  const start = t.repo.g('rev-parse', 'HEAD').trim();
  await t.team.start(() => t.team.team('Build a shop and commit it'));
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
test('undo changes nothing when it would lose your own edits or without a yes, and on another branch it takes the work out only there', async () => {
  const t = await merged(), tip = t.head();
  writeFileSync(join(t.repo.dir, 'src/pay.js'), 'my edit on top\n');
  await t.undo();
  assert.match(t.said(), /Could not undo/); assert.equal(t.head(), tip); assert.equal(readFileSync(join(t.repo.dir, 'src/pay.js'), 'utf8'), 'my edit on top\n');
  t.repo.g('checkout', '-q', '--', 'src/pay.js'); t.repo.g('checkout', '-q', '-b', 'other');
  await t.undo(); assert.match(t.host.lastBody, /made on "main", but you are on "other"/); assert.equal(t.repo.g('rev-parse', 'HEAD~1').trim(), tip); assert.ok(!t.has('src/pay.js')); assert.equal(t.repo.g('rev-parse', 'main').trim(), tip, 'main keeps it');
  t.repo.g('checkout', '-q', '-b', 'older', t.start); await t.undo(); assert.match(t.said(), /is in "main", and you are on "older", where it is not/);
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
