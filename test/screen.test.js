// The real screen in a made-up terminal, with keys pressed the way a person does.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FakeAgent, tempRepo } from './helpers/fake-team.js';
import { DEFAULTS, PLAN, Team, V, brain } from './helpers/shop.js';
import { open, wait } from './helpers/terminal.js';
process.env.WT_SESSION ??= 'test'; // the signs of a modern Windows terminal, on every computer
const { createElement: h } = await import('react');
const { App, picks, visible } = await import('../dist/ui/app.js');
const { Store } = await import('../dist/ui/store.js');
const { stepOf } = await import('../dist/ui/panels.js');
const { AI, hexOf, paint, setDepth, theme } = await import('../dist/ui/theme.js');
const opened = []; after(() => { for (const x of opened) { x.team.stop(); x.term.close(); } }); // also after a failure, or the test would wait forever
const ENTER = '\r', DOWN = '\x1b[B', TAB = '\t';

async function start(o = {}, over = {}) {
  const repo = tempRepo({ 'src/a.js': '1\n' }), store = new Store(), log = [];
  const team = new Team(structuredClone(DEFAULTS), repo.dir, store, 'ask', () => Object.fromEntries(V.map((v) => { const a = new FakeAgent(v, brain(over), log); a.auth = async () => (v === 'gemini' && o.out ? { installed: true, signedIn: false, subscription: false } : { installed: true, signedIn: true, subscription: true, plan: `plan-of-${v}` }); return [v, a]; })));
  team.on('event', (e) => store.hear(e));
  const left = [], ctx = { team, store, yolo: false, leave: (r) => left.push(r), clear: () => store.restart(), say: (text) => store.add({ t: 'msg', who: 'trio', text }, false), note: (level, text) => store.add({ t: 'notice', level, text }, false), chats: { list: () => [], open() {}, fresh() {}, find: () => [], where: '' } };
  const history = [], term = await open(h(App, { ctx, history }), o);
  opened.push({ term, team });
  return { term, team, store, log, left, history, repo };
}

test('the start screen shows who is ready, what each one does and how to log in, until you say something', async () => {
  const { term, team } = await start({ out: true });
  await term.see(/checking/); await team.refreshAuth(); await term.see(/ready · plan-of-claude/);
  const s = term.text(); assert.match(s, /\/login gemini/); assert.match(s, /manager/); assert.match(s, /advisor/); assert.match(s, /\/team whole team/);
  await term.key('h', 'i', ENTER); await term.see(/Claude \(manager\)[\s\S]*hello/); assert.doesNotMatch(term.text(), /plan-of-claude/);
  term.close();
});

test('the menu runs the command you typed out, and never one it only guessed', async () => {
  assert.equal(picks('/mode')[0].text, '/mode', 'not /model, which starts with the same letters'); assert.equal(picks('/')[0].open, true);
  const guess = picks('/branch'); assert.ok(guess.some((x) => x.text === '/merge')); assert.ok(guess.every((x) => x.open));
  assert.deepEqual(picks('@g').map((x) => x.text), ['@gpt', '@gemini']); assert.deepEqual(picks('fix the cart'), []); assert.deepEqual(picks('/team build'), []);
  const { term, team, history } = await start();
  await term.key(...'/mode', ENTER); await term.see(/Which mode\?/); assert.match(term.text(), /▌ +2 +ask: .*\(in use\)/, 'starts on what is set'); await wait(700); await term.key(DOWN, ENTER); await wait(100); assert.equal(team.gate.mode, 'edits');
  await term.key(...'/branch', ENTER); await term.see(/❯ \/merge/); assert.ok(!history.includes('/merge'), 'filled in, not run');
  await term.key('\x15', '@', 'g', 'e', TAB); assert.match(term.text(), /@gemini/);
  term.close();
});

test('"?" shows the keys on an empty line and is a normal letter inside a message', async () => {
  const { term } = await start();
  await term.key('?'); await term.see(/Shift\+Tab +switch the mode/); await term.key('w'); assert.doesNotMatch(term.text(), /switch the mode/); await term.key('h', 'y', '?'); assert.match(term.text(), /❯ why\?/);
  term.close();
});

test('a risky question is marked, starts on Yes, and ignores keys you were already typing', async () => {
  const { term, store } = await start(); let answer;
  void store.approve({ vendor: 'gpt', label: 'chat', kind: 'command', title: 'git push', command: 'git push origin main' }, { risky: 'sends your work to a server', canRemember: false }).then((a) => { answer = a; });
  await term.see(/Careful/); await term.key('y'); assert.equal(answer, undefined, 'too early, so it does not count');
  const s = term.text(); assert.match(s, /\$ git push origin main/); assert.match(s, /this sends your work to a server/); assert.match(s, /▌ +y +Yes, this once/); assert.match(s, /press the letter/);
  await wait(700); await term.key('y'); assert.equal(answer.allow, true); await term.see(/Allowed: git push/);
  term.close();
});

test('a team run shows its step, its progress and who does what, also in a small window', async () => {
  assert.deepEqual(['1. Ideas', '6. Who builds what', 'Who builds it', '7. Building', 'Building', '8. Final check', 'Final review', 'Continuing: x'].map(stepOf), [0, 5, 5, 6, 6, 7, 7, -1]);
  let go; const hold = new Promise((r) => { go = r; });
  const { term, team } = await start({ columns: 60, rows: 24 }, { T2: async () => { await hold; return undefined; }, T3: async () => { await hold; return undefined; } });
  await team.refreshAuth(); void team.start(() => team.team('Build a shop and commit it'));
  await term.see(/Build this\?/, 15000); assert.match(term.text(), /▸ Assign +step 6 of 8/); assert.match(term.text(), /3\. One plan +Claude decides/); await wait(700); await term.key(ENTER);
  for (let i = 0; i < 3 && !/of 3 tasks/.test(term.text()); i++) { await wait(900); if (/Correct\?/.test(term.text())) await term.key(ENTER); }
  await term.see(/1 of 3 tasks/, 20000); await term.see(/T2 +Cart +Claude +building/);
  const live = term.text().split('\n').slice(-16); assert.ok(live.every((l) => [...l].length <= 60), 'nothing runs over the edge');
  go(); await term.see(/to this branch/, 30000); assert.match(term.text(), /src\/cart\.js +\| 1 \+/);
  team.stop(); term.close();
});

test('a quick Enter on the question about a key file commits nothing', async () => {
  const { term, team } = await start({ columns: 100, rows: 40 }, { T1: (v, o) => { writeFileSync(join(o.cwd, 'google-services.json'), '{}'); return undefined; } }), head = async () => (await team.git.head());
  await team.refreshAuth(); team.setMode('auto'); team.onItsOwn = true; void team.start(() => team.team('Build a shop and commit it')); await term.see(/What now with/, 30000); const before = await head();
  assert.match(term.text(), /Careful: a key, login or \.env file is in this work/); assert.match(term.text(), /▌ +n +No, keep the work/); await wait(700); await term.key(ENTER); await term.see(/Nothing was committed\./); assert.equal(await head(), before); term.close();
});

test('a message on its way stands above the input with its keys: the up arrow brings it back, Ctrl+S sends it at once', async () => {
  let n = 0; const stop = (o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(Object.assign(new Error('stopped'), { name: 'StoppedError' })), { once: true }));
  const { term, team } = await start({ columns: 110, rows: 40 }, { T1: async (v, o) => { if (!n++) await stop(o); return undefined; } }); team.cutMs = 10; await team.refreshAuth(); team.setMode('auto'); team.onItsOwn = true; void team.start(() => team.solo('Build the types'));
  await term.see(/T1 .*building/, 15000); await term.key('use whole rupes'); await term.key(ENTER); await term.see(/your message "use whole rupes" +\w+ gets it after this step/); await term.see(/↑ edit it · Ctrl\+S send it now, which interrupts whoever builds/);
  await term.key('\x1b[A'); await term.see(/❯ use whole rupes/); assert.deepEqual(team.run.notes, []); await term.key('\x7f'); await term.key('\x7f'); await term.key('ees'); await term.key(ENTER); await term.see(/your message "use whole rupees"/); assert.deepEqual(team.run.notes, ['use whole rupees']);
  await term.key('\x13'); await term.see(/stops for a moment to read it/); await term.see(/has your message: "use whole rupees"/); await term.see(/In your folder now: src\/types\.js/, 20000); team.stop(); term.close();
});

test('a picture you drag into the window becomes a short name, and @ offers TRIO', async () => {
  const { term, repo, log, team } = await start({ columns: 110, rows: 40 }, { trio: () => ({ text: 'A red dot.' }) }); await team.refreshAuth(); const f = join(repo.dir, '..', 'my shot.png'); writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  await term.key('@tr'); await term.see(/@trio .*ask TRIO, also while the team works/); await term.key(ENTER); await term.key('what is this '); await term.key(`\x1b[200~"${f}"\x1b[201~`); await term.see(/@trio what is this \[image my-shot-[0-9a-f]{8}\.png\]/); await term.key(ENTER); await term.see(/TRIO\s+│? ?A red dot\./); assert.match(log.at(-1).prompt, /what is this \[image my-shot-/); term.close();
});

test('what moves is always shorter than the window, so the terminal never flickers', async () => {
  const many = Array.from({ length: 18 }, (_, i) => ({ id: `T${i + 1}`, title: `Part ${i + 1}`, kind: 'backend', size: 'S', description: 'x', files: [`src/p${i}.js`], depends_on: [], acceptance: ['works'] })), diff = Array.from({ length: 60 }, (_, i) => `+line ${i}`).join('\n');
  await Promise.all([[80, 24], [60, 24], [120, 30], [100, 50]].map(async ([columns, rows]) => {
    let go; const hold = new Promise((r) => { go = r; }), at = `${columns}x${rows}`;
    const over = Object.fromEntries(many.map((t) => [t.id, async () => { await hold; return undefined; }]));
    const { term, team, store } = await start({ columns, rows, measure: true }, { ...over, plan: () => ({ text: JSON.stringify({ ...PLAN, tasks: many }) }) });
    const fits = (what) => { const n = term.height(); assert.ok(n > 5 && n < rows, `${what} at ${at}: ${n} lines\n${term.text()}`); };
    await team.refreshAuth(); await wait(150); fits('start screen'); await term.key('/'); fits('start screen with the menu'); await term.key('\x15', '?'); await wait(100); fits('keys'); await term.key('?');
    void team.start(() => team.team('Build a shop')); await term.see(/Build this\?/, 25000); await wait(700); fits('planning'); await term.key(ENTER);
    for (let i = 0; i < 25 && !/of 18 tasks/.test(term.text()); i++) { await wait(800); if (/Correct\?/.test(term.text())) await term.key(ENTER); }
    await term.see(/of 18 tasks/); await wait(300); fits('building'); if (rows < 30) assert.match(term.text(), /more, \/tasks shows all/);
    await term.key('/'); await wait(100); fits('building with the menu'); await term.key('\x15', '?'); await wait(100); fits('building with the keys'); await term.key('?');
    term.peak(); await term.key(`\x1b[200~${'a long line of pasted text '.repeat(20)}\n${'x\n'.repeat(40)}end\x1b[201~`); await wait(100); fits('a long paste'); const tall = term.peak(); assert.ok(tall < rows, `for a moment ${tall} lines at ${at}`); assert.match(term.text(), /end/); assert.match(term.text(), /line \d+ of \d+/); await term.key('\x15');
    void store.approve({ vendor: 'gpt', label: 'T1', kind: 'edit', title: 'src/a.js', detail: diff }, { risky: 'changes a file outside the project', canRemember: true, always: 'file changes' }); await term.see(/Careful/); await wait(100); fits('a risky change'); assert.match(term.text(), /more lines/); assert.match(term.text(), /▌ +y +Yes/); assert.match(term.text(), / n +No/);
    store.putAside(store.prompts[0]); await term.see(/This waits for you/); await wait(100); fits('a question put aside'); store.takeBack(); go(); team.stop(); store.cancelAll();
    void store.choose('T1 "A long title that goes on" is still not accepted. What now?', [...'smxw'].map((key) => ({ key, label: 'Leave it out and go on, also without T2, T3 and T4, which need it', best: 'nothing serious is open, and every check passes' })), diff).catch(() => {}); await term.see(/What now/); await wait(100); fits('long answers'); store.cancelAll();
    void store.choose('Which one?', Array.from({ length: 40 }, (_, i) => ({ key: String(i + 1), label: `Model ${i}` }))).catch(() => {}); await term.see(/Type to search/); await wait(100); fits('a long list');
  }));
});

test('while they work you see how long each AI took and how many tokens it wrote', async () => {
  const { took, many, spent } = await import('../dist/ui/theme.js'); assert.deepEqual([4_000, 380_000, 3_980_000, 3_600_000].map(took), ['4s', '6m 20s', '1h 6m 20s', '1h 0m 0s']); assert.deepEqual([940, 81_400, 999_960, 1_234_567].map(many), ['940', '81.4k', '1.0M', '1.2M']);
  assert.equal(spent(3_980_000, 81_400), '1h 6m 20s · ↓ 81.4k tokens'); assert.equal(spent(4_000), '4s', 'nothing made up when a program tells no number');
  let go; const hold = new Promise((r) => { go = r; }), held = (n) => async (v, o) => { o.onTokens(200); o.onTokens(n); await hold; return undefined; };
  const { term, team } = await start({ columns: 120, rows: 40, measure: true }, { idea: (v, o) => { o.onTokens(v === 'gpt' ? 1500 : 500); return undefined; }, T2: held(2300), T3: held(700) }); team.gate.mode = 'edits'; await team.refreshAuth(); void team.start(() => team.team('Build a shop'));
  for (let i = 0; i < 40 && !/1 of 3 tasks/.test(term.text()); i++) { await wait(400); if (/Build this\?|Correct\?/.test(term.text())) { await wait(700); await term.key(ENTER); } }
  await term.see(/T2 +Cart +Claude +building +\(\d+s · ↓ 2\.3k tokens\)/); await term.see(/T3 +Pay +Gemini +building +\(\d+s · ↓ 700 tokens\)/);
  await term.see(/are building \((?:\dm )?\d+s · ↓ 5\.5k tokens\)/); assert.match(term.text(), /Claude \S+ · ↓ 2\.8k +· +GPT \S+ · ↓ 1\.5k +· +Gemini \S+ · ↓ 1\.2k/); assert.deepEqual(team.spending().map((u) => u.tokens), [2800, 1500, 1200]);
  go(); team.stop();
});

test('a question stands still while the others work, and what they did comes after your answer', async () => {
  const { term, team, store } = await start({ columns: 100, rows: 30, measure: true }), saved = []; store.saved = (e) => saved.push(e.t);
  const task = (id, status, owner) => ({ id, status, owner, builder: owner, reviewer: 'gpt', round: 0 }), ids = ['T1', 'T2', 'T3', 'T4'];
  team.run = { id: 'x', goal: 'shop', status: 'building', notes: [], turns: 9, tasks: [task('T1', 'merged', 'claude'), task('T2', 'working', 'gpt'), task('T3', 'working', 'gemini'), task('T4', 'reviewing', 'claude')], plan: { title: 'Shop', tasks: ids.map((id) => ({ id, title: `Part ${id}`, depends_on: [] })) } };
  let end; void team.start(() => new Promise((r) => { end = r; })); team.active.set('g', { vendor: 'gemini', label: 'T3', since: Date.now(), last: 'Edit src/pay.js' });
  let answer; void store.approve({ vendor: 'gemini', label: 'T3', kind: 'command', title: 'npm install x', command: 'npm install x' }, { canRemember: true }).then((a) => { answer = a; });
  await term.see(/Gemini wants to run a command/); await wait(700); const heights = new Set();
  for (let i = 0; i < 12; i++) {
    if (i % 3) team.active.set('c', { vendor: 'claude', label: i % 2 ? 'reviews T2' : 'joins', since: Date.now(), last: `Read src/f${i}.js` }); else team.active.delete('c');
    team.emit('event', { t: 'tick' }); team.emit('event', { t: 'tool', who: 'claude', label: 'T4', text: `Read src/f${i}.js` }); await wait(90); heights.add(term.height());
  }
  assert.equal(heights.size, 1, `the question moved: ${[...heights]}`); assert.doesNotMatch(term.text(), /src\/f3\.js/); await term.see(/The others go on: 12 new after your answer/); assert.equal(saved.filter((x) => x === 'tool').length, 12, 'it is saved at once');
  await term.key(ENTER); await wait(200); assert.equal(answer.allow, true); assert.deepEqual(store.items.filter((x) => x.t === 'tool').map((x) => x.text), Array.from({ length: 12 }, (_, i) => `Read src/f${i}.js`)); assert.equal(store.later, 0); end();
});

test('a long message shows the part around the cursor', () => {
  const v = visible('one\ntwo\n' + 'x'.repeat(25), 4, 10, 3); assert.deepEqual(v.rows.map((r) => r.text), ['one', 'two', 'xxxxxxxxxx']); assert.deepEqual(v.rows.map((r) => r.at), [false, true, false]); assert.equal(v.all, 5);
  assert.deepEqual(visible('x'.repeat(20), 10, 10, 3).rows.map((r) => r.at), [false, true]); assert.deepEqual(visible('', 0, 10, 3).rows, [{ text: '', from: 0, at: true }]);
  assert.equal(picks('/quit')[0].text, '/exit'); assert.ok(!picks('/quit')[0].open, 'one Enter is enough');
});

test('colours: every AI has its own, and there are none at all with NO_COLOR', () => {
  assert.equal(new Set(Object.values(AI).map((t) => hexOf(t))).size, 3);
  const ui = new URL('../dist/ui/', import.meta.url).href, code = `await import('${ui}load.js'); const { renderToString } = await import('ink'); const { createElement } = await import('react'); const { Md } = await import('${ui}markdown.js'); process.stdout.write(renderToString(createElement(Md, { text: '# Hi\\n- \`x\`' })) + '|' + process.env.FORCE_COLOR);`;
  const show = (env) => { const e = { ...process.env, ...env }; for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k]; return execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: e, encoding: 'utf8' }); };
  const off = show({ NO_COLOR: '1', FORCE_COLOR: undefined }); assert.ok(!off.includes('\x1b['), JSON.stringify(off)); assert.match(off, /Hi[\s\S]*• x[\s\S]*\|undefined$/, 'the programs trio starts do not get the switch');
  assert.ok(!show({ NO_COLOR: '1', FORCE_COLOR: '3' }).includes('\x1b['), 'NO_COLOR wins');
  assert.ok(show({ NO_COLOR: undefined, FORCE_COLOR: '3' }).includes('\x1b[38'));
  const was = theme().depth;
  try {
    setDepth(24); assert.match(paint('aiGemini', 'Gemini', true), /^\x1b\[1;38;2;\d+;\d+;\d+mGemini\x1b\[22;39m$/);
    for (const d of [0, 4]) { setDepth(d); assert.equal(paint('aiGemini', 'Gemini', true), 'Gemini'); }
  } finally { setDepth(was); }
});
