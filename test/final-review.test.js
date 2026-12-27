import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { j } from './helpers/fake-team.js';
import { DEFAULTS, LimitError, make } from './helpers/shop.js';
const { severityOf } = await import('../dist/engine/schemas.js');
const issue = (severity, text) => ({ severity, file: 'src/cart.js:1', text });

test('a serious problem holds work back, even next to the word "approve" or under another name', async () => {
  for (const [said, is] of [['critical', 'blocker'], ['Blocker', 'blocker'], ['high', 'major'], ['P1', 'major'], ['medium', 'major'], ['', 'major'], [undefined, 'major'], ['minor', 'minor'], ['LOW', 'minor'], ['nitpick', 'minor'], ['info', 'minor']]) assert.equal(severityOf(said), is, String(said));
  let looks = 0, built = 0;
  const t = await make({
    solo: () => undefined,
    T1: (v, o) => { writeFileSync(join(o.cwd, 'src/types.js'), `// ${++built}\n`); return j({ status: 'done', summary: 'x' }); },
    'reviews T1': () => (++looks === 1 ? j({ verdict: 'approve', summary: 'nice', issues: [issue('critical', 'anyone can log in')] }) : undefined),
  }, { 'to this branch': 'p' });
  await t.team.start(() => t.team.solo('one small thing'));
  assert.equal(t.team.run.status, 'merged', t.text()); assert.equal(built, 2, 'it goes back to the author');
  assert.match(t.log.filter((x) => x.label === 'T1')[1].prompt, /anyone can log in/);
  assert.ok(!t.log.some((x) => x.label === 'final review'), 'one reviewed task needs no second look, which saves quota');
});

test('the joined result is reviewed by two AIs who do not manage; what they find is fixed and looked at again', async () => {
  const t = await make({
    'gpt:final review': (v, o) => (existsSync(join(o.cwd, 'fixed.txt')) ? undefined : j({ verdict: 'changes', summary: 'no', issues: [issue('major', 'cart never calls pay'), issue('minor', 'spelling')] })),
    'joint fix': (v, o) => { writeFileSync(join(o.cwd, 'fixed.txt'), 'x\n'); return j({ status: 'done', summary: 'joined them' }); },
  }, { 'to this branch': 'p' });
  await t.team.start(() => t.team.team('Build a shop'));
  assert.equal(t.team.run.status, 'merged', t.text());
  const looks = t.log.filter((x) => x.label === 'final review');
  assert.deepEqual([...new Set(looks.map((x) => x.vendor))].sort(), ['gemini', 'gpt']); assert.equal(looks.length, 4); assert.ok(looks.every((x) => x.access === 'read'));
  assert.match(looks[0].prompt, /src\/pay\.js/); assert.match(looks[3].prompt, /cart never calls pay/);
  const fix = t.log.filter((x) => x.label === 'joint fix'); assert.equal(fix.length, 1); assert.match(fix[0].prompt, /cart never calls pay/); assert.ok(!fix[0].prompt.includes('spelling'));
  assert.ok(readFileSync(join(t.repo.dir, 'fixed.txt'), 'utf8')); assert.deepEqual(t.team.run.open, []);
});

test('what stays open is said before you merge and in the report; a light council uses one reviewer', async () => {
  const t = await make({
    'final review': () => j({ verdict: 'changes', summary: 'no', issues: [issue('blocker', 'money is lost')] }),
    'joint fix': (v, o) => { writeFileSync(join(o.cwd, 'try.txt'), 'x\n'); return j({ status: 'done', summary: 'tried' }); },
  }, { 'to this branch': 'n' }, { cfg: { council: 'light' } });
  await t.team.start(() => t.team.team('Build a shop and commit it'));
  assert.equal(t.team.run.status, 'ready', t.text());
  assert.equal(t.log.filter((x) => x.label === 'final review').length, 2, 'one look, one more after the fix, then it stops');
  assert.match(t.host.lastBody, /Still open[\s\S]*money is lost/); assert.match(t.log.find((x) => x.label === 'report').prompt, /money is lost/);
  assert.equal(DEFAULTS.council, 'full');
});

test('when nobody is free for the second look, the problem stays open instead of disappearing', async () => {
  let looks = 0;
  const t = await make({
    'final review': () => { if (++looks > 2) throw new LimitError('no quota', Date.now() + 3600_000); return j({ verdict: 'changes', summary: 'no', issues: [issue('major', 'money is lost')] }); },
    'joint fix': (v, o) => { writeFileSync(join(o.cwd, 'try.txt'), 'x\n'); return j({ status: 'done', summary: 'tried' }); },
  }, { 'to this branch': 'n' });
  await t.team.start(() => t.team.team('Build a shop and commit it'));
  assert.equal(t.team.run.status, 'ready', t.text()); assert.equal(t.team.run.open.length, 2);
  assert.match(t.host.lastBody, /money is lost \(a fix was made, but nobody was free to check it\)/);
});

test('a fix to the joined work is still reviewed when trio was stopped right after it', async () => {
  let red = true, stopped = false; const t = await make({
    solo: () => undefined,
    'joint fix': (v, o) => { red = false; writeFileSync(join(o.cwd, 'fixed.txt'), 'x\n'); return j({ status: 'done', summary: 'fixed' }); },
    'final review': () => { if (!stopped) { stopped = true; t.team.stop(); } return undefined; },
  }, { 'to this branch': 'n' });
  t.team.checks = async (d) => (/main$/.test(d) && red && t.log.some((x) => x.label === 'T1') ? [{ cmd: 'npm test', ok: false, tail: 'boom' }] : []);
  await t.team.start(() => t.team.solo('one small thing, and commit it')); assert.equal(t.team.run.jointFix, true, t.text()); assert.notEqual(t.team.run.status, 'ready');
  const before = t.log.filter((x) => x.label === 'final review').length;
  await t.team.start(() => t.team.resume()); assert.equal(t.team.run.status, 'ready', t.text());
  assert.ok(t.log.filter((x) => x.label === 'final review').length > before, 'the fix is looked at after the break');
});
