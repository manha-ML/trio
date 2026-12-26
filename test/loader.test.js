// trio's own loader: three dots that hop. They show who really works, wait with you, and are the same for every AI.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { open, wait } from './helpers/terminal.js';
process.env.WT_SESSION ??= 'test';
const { createElement: h } = await import('react');
const { Hop, Trio } = await import('../dist/ui/loader.js');
const ALL = ['claude', 'gpt', 'gemini'], terms = []; after(() => { for (const t of terms) t.close(); });
const show = async (o) => { const t = await open(h(Trio, { team: ALL, working: [], step: -1, done: 0, waiting: false, poked: () => 0, width: 80, ...o }), { columns: 80 }); terms.push(t); return t; };
/** The three dots as they were in every picture for a while. */
async function watch(t, ms = 1300) { const seen = []; for (const end = Date.now() + ms; Date.now() < end; await wait(25)) { const m = /([.•˙]{3})  /.exec(t.text()); if (m) seen.push([...m[1]]); } return seen; }

test('only the dots of those who work hop, one after the other', async () => {
  const t = await show({ working: ['claude', 'gemini'], step: 5 }), seen = await watch(t); assert.match(t.text(), /Claude and Gemini are building/);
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
