// Questions of the team: a recommended answer, an answer in your own words, and talking about it before you answer.
import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { FakeAgent, j, tempRepo } from './helpers/fake-team.js';
import { DEFAULTS, PLAN, Team, V, brain, make } from './helpers/shop.js';
import { open, wait } from './helpers/terminal.js';
process.env.WT_SESSION ??= 'test';
const { createElement: h } = await import('react');
const { App } = await import('../dist/ui/app.js');
const { Store } = await import('../dist/ui/store.js');
const { Gate } = await import('../dist/core/gate.js');
const opened = []; after(() => { for (const x of opened) { x.team.stop(); x.term.close(); } });
const ENTER = '\r', ESC = '\x1b', bad = (text) => j({ verdict: 'changes', summary: 'no', issues: [{ severity: 'major', file: 'src/types.js:1', text }] });
/** Chooses "in your own words" the first time, writes the text, and takes the second answer after that. */
const own = (text, then) => { let n = 0; return (q) => (/Your own answer/.test(q) ? text : n++ ? then : 'w'); };
const best = (c) => c.filter((x) => x.best).map((x) => x.key + (typeof x.best === 'string' ? ` ${x.best}` : '')).join();
const watch = (t) => { const seen = [], choose = t.host.choose.bind(t.host); t.host.choose = (q, c, b) => { seen.push([q, c]); return choose(q, c, b); }; return (text) => seen.filter(([q]) => q.includes(text)).map(([, c]) => c); };

test('work that is not accepted can go on with your own words, and the reviewer judges by them too', async () => {
  let said = false; const t = await make({
    T1: (v, o) => { if (o.prompt.includes('Keep the old names')) said = true; writeFileSync(join(o.cwd, 'src', 'types.js'), said ? 'old names\n' : `// ${t.log.length}\n`); return j({ status: 'done', summary: 'ok', verified: [], left_out: [], question: null }); },
    'reviews T1': (v, o) => (o.prompt.includes('About T1: Keep the old names') ? undefined : bad('new names are missing')),
  }, { 'still not accepted': own('Keep the old names', 's'), 'to this branch': 'p' });
  const cards = watch(t); await t.team.start(() => t.team.team('shop'));
  const [c, ...more] = cards('still not accepted'); assert.equal(more.length, 0, 'asked once, then your words settled it'); assert.equal(best(c), 's'); assert.match(c[0].label, /also without T2, T3, which need it/); assert.match(c.at(-1).label, /^Tell \w+ what to do, in your own words$/);
  assert.ok(existsSync(join(t.repo.dir, 'src/types.js'))); assert.ok(existsSync(join(t.repo.dir, 'src/pay.js')), 'the tasks behind it went on');
});

test('before merging you can ask for a change in your own words, and it is reviewed again', async () => {
  const t = await make({ 'joint fix': (v, o) => { assert.match(o.prompt, /The user wants:\n"""\nMake it blue/); writeFileSync(join(o.cwd, 'src', 'blue.js'), 'blue\n'); return j({ status: 'done', summary: 'blue', verified: [], left_out: [], question: null }); } }, { 'to this branch': own('Make it blue', 'p') });
  const cards = watch(t); await t.team.start(() => t.team.solo('add the types and commit it'));
  assert.equal(cards('to this branch').length, 2); assert.match(best(cards('to this branch')[0]), /^p reviewed/); assert.ok(existsSync(join(t.repo.dir, 'src/blue.js'))); assert.ok(t.log.some((x) => x.label === 'final review' && x.prompt.includes('Make it blue')));
});

test('trio recommends by what really happened, and never vouches for work with doubts', async () => {
  const t = await make({ 'final review': () => bad('it leaks'), 'joint fix': () => j({ status: 'done', summary: 'tried', verified: [], left_out: [], question: null }) }, { 'to this branch': 'n' }); let cards = watch(t); await t.team.start(() => t.team.team('shop, and commit it'));
  assert.equal(best(cards('to this branch')[0]), 'n something serious is still open'); assert.equal(best(cards('Build this?')[0]), 's');
  const one = await make({}, { 'to this branch': 'n' }); for (const v of ['gpt', 'gemini']) one.team.auth[v] = { installed: true, signedIn: false, subscription: false }; cards = watch(one); await one.team.start(() => one.team.solo('add the types and commit it')); assert.equal(best(cards('to this branch')[0]), 'n no other AI looked at all of it');
  const no = await make({ 'gpt:sign-off': () => j({ agree: false, blocking: 'unsafe', bids: [] }) }, { 'Build this?': 'k' }); cards = watch(no); await no.team.start(() => no.team.team('shop')); assert.equal(best(cards('Build this?')[0]), 'c someone on the team disagrees');
});

test('an own answer to any other question is talked over, and the question comes back', async () => {
  const t = await make({ discussion: (v, o) => { assert.equal(o.access, 'read'); return 'It only runs your own tests.'; } }, { 'trio runs these commands itself': own('What do they do to my files?', 'y') }, { mode: 'edits', files: { 'package.json': '{"scripts":{"test":"node -e 0"}}' } });
  await t.team.start(() => t.team.solo('add the types'));
  const talk = t.log.find((x) => x.label === 'discussion'); assert.match(talk.prompt, /What do they do to my files\?/); assert.match(talk.prompt, /trio runs these commands itself[\s\S]*Change them/); assert.match(t.text(), /only runs your own tests/); assert.equal(t.host.asked.filter((x) => /trio runs these commands itself/.test(x) && !/Your own/.test(x)).length, 2);
});

async function screen(over = {}, o = {}) {
  const store = new Store(), log = [], team = new Team(structuredClone(DEFAULTS), tempRepo({ 'src/a.js': '1\n' }).dir, store, 'ask', () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, brain(over), log)])));
  team.on('event', (e) => store.hear(e)); await team.refreshAuth();
  const term = await open(h(App, { ctx: { team, store, yolo: false, leave() {}, clear() {}, say() {}, note: (level, text) => store.add({ t: 'notice', level, text }, false), chats: { list: () => [] } }, history: [] }), o); opened.push({ term, team });
  return { term, team, store, log };
}

test('Esc puts a question aside to talk about it, and an empty line brings it back', async () => {
  const { term, team, store, log } = await screen({ discussion: (v, o) => (o.session ? 'Second answer.' : 'I would leave it out, because it breaks the cart.') });
  void team.start(async () => { store.answer = await team.decide('T1 "Look" is still not accepted. What now?', [{ key: 's', label: 'Leave it out', best: true }, { key: 'x', label: 'Stop here' }], 'the reason', 'Tell GPT what to do'); });
  await term.see(/still not accepted/); assert.match(term.text(), /▌ +s +Leave it out +\(recommended\)/); assert.match(term.text(), /w +Tell GPT what to do/); assert.match(term.text(), /Esc talk about it first/);
  await term.key(ESC); await term.see(/This waits for you/); assert.doesNotMatch(term.text(), /▌ +s/);
  await term.key(...'why?', ENTER); await term.see(/it breaks the cart/); assert.equal(store.answer, undefined, 'talking decides nothing'); assert.match(log.at(-1).prompt, /still not accepted[\s\S]*the reason/);
  await term.key(...'and then', ENTER); await term.see(/Second answer/); assert.equal(log.at(-1).prompt, 'and then', 'the same talk goes on');
  await term.key(ENTER); await term.see(/▌ +s +Leave it out/); await wait(700);
  // Your own answer: typed or pasted, several lines too. A half-written one is still there after a look elsewhere.
  await term.key('w'); await term.see(/Your own answer/); await term.key('\x1b[200~use the old\r\nnames\x1b[201~'); await term.key(ESC); await term.see(/This waits for you/); await term.key(ENTER); await term.see(/use the old/);
  await term.key(ENTER); await wait(100); assert.deepEqual(store.answer, { text: 'use the old\nnames' });
});

test('what you answer stays on screen and in the saved chat, like any other message', async () => {
  const { term, team, store } = await screen(), saved = []; store.saved = (e) => { if (e.who === 'you') saved.push(e.text); }; let verdict;
  void team.start(async () => { store.answer = await store.text('What should change?'); }); await term.see(/What should change/); await wait(150);
  await term.key('\x1b[200~keep the old\r\nnames\x1b[201~', ENTER); await term.see(/❯ keep the old\n +names/); assert.equal(store.answer, 'keep the old\nnames');
  void store.approve({ vendor: 'gpt', label: 'T2', kind: 'command', title: 'npm test', command: 'npm test' }, { canRemember: true }).then((v) => { verdict = v; }); await term.see(/wants to run a command/); await wait(700);
  await term.key('n'); await wait(100); await term.key(...'run the linter instead', ENTER); await term.see(/❯ run the linter instead/); assert.equal(verdict.allow, false); assert.match(verdict.message, /run the linter/);
  assert.deepEqual(saved, ['keep the old\nnames', 'run the linter instead']);
  void team.start(async () => { store.answer = await store.text('Anything else?'); }); await term.see(/Anything else/); await wait(150); await term.key(ENTER); await wait(150); assert.equal(store.answer, ''); assert.equal(saved.length, 2, 'an empty answer prints nothing');
});

test('text pasted onto a card is never an answer: it opens the text field, or nothing at all', async () => {
  const { term, team, store } = await screen(), PASTE = ['\x1b[200~y keep the old\rnames\x1b[201~', 'y keep the old\rnames'], push = { vendor: 'gpt', label: 'T2', kind: 'command', title: 'git push', command: 'git push' };
  for (const paste of PASTE) { // with and without the terminal saying that it is a paste
    let verdict; void store.approve(push, { risky: 'changes a server', canRemember: false }).then((v) => { verdict = v; }); await term.see(/wants to run a command/); await wait(900);
    await term.key(paste); await term.see(/What should GPT do instead\?[\s\S]*y keep the old\n?[\s\S]*names/); await term.key(ENTER); await wait(50); assert.equal(verdict, undefined, 'the Enter right behind it is not taken');
    await term.key(ESC); await term.see(/▌ +y +Yes, this once/); await wait(700); await term.key('n'); await term.see(/y keep the old/); await wait(100); await term.key(ENTER); await wait(100); assert.equal(verdict.allow, false); assert.match(verdict.message, /y keep the old\nnames$/);
    // A question that takes your own words, and the plan card, get the text too.
    for (const [q, list] of [['Now?', [{ key: 's', label: 'Skip', best: true }, { key: 'w', label: 'Write', text: true }]], ['Build this?', [{ key: 's', label: 'Start' }, { key: 'c', label: 'Change', text: true }]]]) {
      const got = []; void store.choose(q, list).then(async (k) => { got.push(k); got.push(await store.text(`${q} Your words:`)); }); await term.see(/↑↓ choose/); await wait(900);
      await term.key(paste); await term.see(/Your words:[\s\S]*y keep the old/); assert.deepEqual(got, [list[1].key]); await wait(700); await term.key(ENTER); await wait(100); assert.deepEqual(got[1], 'y keep the old\nnames');
    }
    // A menu takes no text. Enter does nothing until you choose.
    let key; void store.menu('Which mode?', [{ key: '0', label: 'One' }, { key: '1', label: 'Two' }]).then((k) => { key = k; }); await term.see(/Which mode/); await wait(900);
    await term.key(paste); await term.see(/takes no text/); await wait(700); await term.key(ENTER); await wait(100); assert.equal(key, undefined); await term.key('\x1b[B', ENTER); await wait(100); assert.equal(key, '0');
  }
  void store.text('Another question?'); await term.see(/Another question/); assert.doesNotMatch(term.text().split('Another question').at(-1), /y keep the old/, 'the text does not come back in a later question'); void team;
});

test('Esc twice still stops everyone, and a later question is not hidden behind the one you put aside', async () => {
  const { term, team, store } = await screen(); let verdict;
  void team.start(() => team.decide('First?', [{ key: 'a', label: 'One' }])); await term.see(/First\?/); await term.key(ESC); await term.see(/This waits for you/); await wait(2100);
  void store.approve({ vendor: 'gpt', label: 'T2', kind: 'command', title: 'npm test', command: 'npm test' }, { canRemember: true, always: 'npm test' }).then((v) => { verdict = v; });
  await term.see(/wants to run a command/); await wait(700); await term.key('y'); await wait(100); assert.equal(verdict.allow, true); await term.see(/This waits for you/);
  await term.key(ESC, ESC); await wait(200); assert.equal(team.busy, false); assert.equal(store.prompts.length, 0); assert.match(term.text(), /what should we build/);
});

test('two Escs with something typed in between do not stop anyone', async () => {
  const { term, team, store } = await screen(); void team.start(() => team.decide('First?', [{ key: 'a', label: 'One' }], '', 'Say it yourself')); await term.see(/First\?/); await wait(700);
  await term.key(ESC); await term.see(/This waits for you/); await term.key(ENTER); await term.see(/First\?/); await wait(700); await term.key(ESC); await wait(150); assert.equal(team.busy, true, term.text()); assert.equal(store.prompts.length, 1); await term.see(/This waits for you/);
  await term.key(ESC); await wait(200); assert.equal(team.busy, false, 'two in a row do');
});

test('a talk about a permission never raises a new question, because the first one is still waiting', async () => {
  const asked = [], g = new Gate('ask', { approve: async (r) => { asked.push(r); return { allow: true }; } }), r = { vendor: 'claude', access: 'read', cwd: process.cwd(), kind: 'read', title: 'Read .env', paths: ['.env'] };
  assert.equal((await g.request({ ...r, label: 'discussion' })).allow, false); assert.equal(asked.length, 0); assert.equal((await g.request({ ...r, label: 'chat' })).allow, true); assert.equal(asked.length, 1);
});
