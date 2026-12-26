// The typing bar: no key is lost when several arrive at once, and Tab fills in what it can.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { FakeAgent, tempRepo } from './helpers/fake-team.js';
import { DEFAULTS, Team, V, brain } from './helpers/shop.js';
import { open, wait } from './helpers/terminal.js';
process.env.WT_SESSION ??= 'test';
const { createElement: h } = await import('react');
const { App, picks } = await import('../dist/ui/app.js');
const { Store } = await import('../dist/ui/store.js');
const opened = []; after(() => { for (const x of opened) { x.team.stop(); x.term.close(); } });
const TAB = '\t', ENTER = '\r', UP = '\x1b[A', DOWN = '\x1b[B', LEFT = '\x1b[D', CLEAR = '\x15';
async function start() {
  const store = new Store(), said = [], team = new Team(structuredClone(DEFAULTS), tempRepo({ 'a.js': '1\n' }).dir, store, 'ask', () => Object.fromEntries(V.map((v) => { const a = new FakeAgent(v, brain(), []); a.models = async () => [{ id: 'default', name: 'D', efforts: [], isDefault: true }, { id: 'big-1', name: 'Big', efforts: ['low', 'high'] }, { id: 'small-1', name: 'Small', efforts: ['low'] }]; return [v, a]; })));
  team.message = async (t) => { said.push(t); }; team.on('event', (e) => store.hear(e)); await team.refreshAuth(); await team.learnModels();
  const left = [], history = [], term = await open(h(App, { ctx: { team, store, yolo: false, leave: (r) => left.push(r), clear() {}, say() {}, note: (level, text) => store.add({ t: 'notice', level, text }, false), chats: { list: () => [] } }, history }), { columns: 110 }); opened.push({ term, team });
  /** What stands in the typing bar. */
  const line = () => (/│ ❯ (.*?) *│/.exec(term.text())?.[1] ?? '').replace('▌', '').trimEnd();
  return { term, team, store, said, left, history, line };
}

test('keys that arrive together each do their own job, as if typed slowly', async () => {
  const t = await start();
  await t.term.key('/te\t'); assert.equal(t.line(), '/team'); await t.term.key(`${CLEAR}/mod\t`); assert.match(t.line(), /^\/mode/, 'clear, text and Tab in one piece');
  await t.term.key(`${CLEAR}hello wrold\x17world`); assert.equal(t.line(), 'hello world'); await t.term.key('!\x7f?'); assert.equal(t.line(), 'hello world?'); await t.term.key('\x01so '); assert.equal(t.line(), 'so hello world?');
  await t.term.key('\r'); await t.term.key('second\r'); assert.deepEqual(t.said, ['so hello world?', 'second']); assert.equal(t.line(), 'what should we build?');
  // Many single keys without a pause between them, faster than the screen is drawn.
  const { stdin } = t.term; for (const k of ['a', 'b', 'c', LEFT, 'X', '\x05', 'd']) stdin.write(k); await wait(200); assert.equal(t.line(), 'abXcd');
});

test('pasted code stays text, with its tabs and lines, and nothing is sent', async () => {
  const t = await start();
  await t.term.key('if x:\n\treturn 1\n'); assert.equal(t.said.length, 0); assert.match(t.term.text(), /if x:[\s\S]*return 1/); await t.term.key(CLEAR); for (let i = 0; i < 3; i++) await t.term.key('\x7f');
  await t.term.key(CLEAR, 'a\tb'); assert.match(t.line(), /^a\s+b$/); await t.term.key(ENTER); assert.match(t.said.at(-1), /a\tb$/);
});

test('Tab also fills in what follows a command, and Enter sends what you typed', async () => {
  const t = await start();
  await t.term.key(...'/login g', TAB); assert.equal(t.line(), '/login gpt'); await t.term.key(CLEAR, ...'/model c', TAB, TAB); assert.equal(t.line(), '/model claude big-1'); await t.term.key(TAB); assert.equal(t.line(), '/model claude big-1 low');
  await t.term.key(CLEAR, ...'/council ', DOWN, DOWN, TAB); assert.equal(t.line(), '/council light'); await t.term.key(ENTER); assert.equal(t.team.cfg.council, 'light');
  await t.term.key(...'/login ', ENTER); assert.deepEqual(t.left, [{ why: 'login' }], 'the words below are only offered, so this is /login alone');
  assert.deepEqual(picks('/use gemini ').map((x) => x.text), ['/use gemini on', '/use gemini off']); assert.deepEqual(picks('/theme dark'), []); assert.deepEqual(picks('/mode x'), []);
  await t.term.key(UP); assert.equal(t.line(), '/login'); await t.term.key(UP); assert.equal(t.line(), '/council light', 'further back, not into the words below'); await t.term.key(DOWN); await t.term.key(DOWN); assert.equal(t.line(), 'what should we build?');
});
