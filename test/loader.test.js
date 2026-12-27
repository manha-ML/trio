// trio's own loader: three little faces that throw each other the work, or in a narrow window three dots that hop. They show who really works, wait with you, and are the same for every AI.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { open, wait } from './helpers/terminal.js';
process.env.WT_SESSION ??= 'test';
const { createElement: h } = await import('react');
const { Hop, Trio, faces } = await import('../dist/ui/loader.js');
const { FACE, HOP } = await import('../dist/ui/theme.js');
const ALL = ['claude', 'gpt', 'gemini'], terms = []; after(() => { for (const t of terms) t.close(); });
const show = async (o) => { const t = await open(h(Trio, { team: ALL, working: [], step: -1, done: 0, waiting: false, poked: () => 0, width: 60, ...o }), { columns: 80 }); terms.push(t); return t; };
/** The three dots as they were in every picture for a while. */
async function watch(t, ms = 1300) { const seen = []; for (const end = Date.now() + ms; Date.now() < end; await wait(25)) { const m = /([.•˙]{3})  /.exec(t.text()); if (m) seen.push([...m[1]]); } return seen; }

test('only the dots of those who work hop, one after the other', async () => {
  const t = await show({ working: ['claude', 'gemini'], step: 6 }), seen = await watch(t); assert.match(t.text(), /Claude and Gemini are building/);
  for (const i of [0, 2]) assert.deepEqual(new Set(seen.map((x) => x[i])), new Set(['.', '•', '˙']), `dot ${i}`); assert.deepEqual(new Set(seen.map((x) => x[1])), new Set(['.']), 'GPT rests'); assert.ok(seen.some((x) => x[0] !== x[2]), 'a wave, not all at once');
  assert.match((await show({ working: ['gpt'] })).text(), /GPT is thinking/); assert.match((await show({ working: ALL, step: 0 })).text(), /Claude, GPT and Gemini are thinking up ideas/);
});
test('they stand still while trio waits for you, and hop with your keys', async () => {
  const still = await show({ working: ['gpt'], waiting: true }); assert.match(still.text(), /•••  waiting for you/); assert.equal(new Set((await watch(still, 500)).map(String)).size, 1);
  let at = 0; const t = await show({ working: ['gpt'], poked: () => at }); at = Date.now() + 5000; const seen = await watch(t, 600); assert.ok(seen.slice(8).every((x) => new Set(x).size === 1 && x[0] !== '.'), 'all three together');
});
test('every AI has the same sign for working', async () => {
  for (const who of ALL) { const t = await open(h(Hop, { who }), { columns: 20 }); terms.push(t); const seen = new Set(); for (let i = 0; i < 45; i++) { seen.add(t.text().trim()); await wait(25); } assert.deepEqual(seen, new Set(['.', '•', '˙']), who); }
});

const line = (p) => p.map((x) => x.text).join(''), lap = (working, mood = 'work', n = 60) => Array.from({ length: n }, (_, f) => faces(ALL, working, f, mood));
test('the three faces: who works catches the work, the others sleep, and nothing ever moves sideways', () => {
  const all = lap(['claude', 'gemini']), at = (p, i) => line(p).slice(1 + i * 8, 6 + i * 8);
  for (const p of [...all, ...lap(ALL), ...lap(['gpt']), ...lap([]), ...lap(ALL, 'party'), ...lap(ALL, 'still')]) { assert.equal(line(p).length, 23, line(p)); for (const i of [0, 1, 2]) assert.ok(Object.values(FACE).includes(at(p, i)), line(p)); }
  assert.deepEqual(new Set(all.map((p) => at(p, 1))), new Set([FACE.sleep]), 'GPT has nothing to do'); for (const i of [0, 2]) assert.ok(all.some((p) => at(p, i) === FACE.glad), 'catches it'); assert.ok(all.some((p) => at(p, 0) === FACE.blink));
  for (const p of all) { const ball = line(p).replaceAll(/\([^)]*\)/g, '').trim(), held = [0, 2].filter((i) => at(p, i) === FACE.glad).length; assert.equal(ball.length + held, 1, `the work is in one place: ${line(p)}`); if (ball) assert.ok(HOP.includes(ball)); }
  const over = all.flatMap((p) => { const x = line(p).replaceAll(/\([^)]*\)/g, '     ').search(/\S/); return x < 0 ? [] : [x]; }); assert.deepEqual([...new Set(over)].sort((a, b) => a - b), [6, 7, 8, 14, 15, 16], 'over the sleeping one, there and back');
});
test('the faces cheer when a task is done, look at you when they wait, and one alone plays alone', async () => {
  assert.ok(lap(ALL, 'party').some((p) => line(p) === [0, 1, 2].map(() => `\\${FACE.glad}/`).join(' '))); assert.equal(new Set(lap(ALL, 'still').map(line)).size, 1); assert.equal(line(lap(ALL, 'still')[0]).trim(), [FACE.open, FACE.open, FACE.open].join('   '));
  for (const v of ALL) assert.deepEqual(new Set(lap([v]).map((p) => line(p).replaceAll(/\([^)]*\)/g, '').trim())), new Set(HOP), v);
  const t = await show({ working: ['claude', 'gpt'], step: 6, width: 80, spent: '6m 20s · ↓ 81.4k tokens' }), seen = new Set(); for (let i = 0; i < 80; i++) { seen.add(t.text().trim()); await wait(25); }
  assert.ok(seen.size > 4, 'it moves'); for (const x of seen) assert.match(x, /\) {1,6}[.•˙o']? *Claude and GPT are building \(6m 20s · ↓ 81\.4k tokens\)$/);
});
