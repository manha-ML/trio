// The real screen in a made-up terminal, with keys pressed the way a person does.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
const { blend, paint } = await import('../dist/ui/theme.js');
const opened = []; after(() => { for (const x of opened) { x.team.stop(); x.term.close(); } }); // also after a failure, or the test would wait forever
const ENTER = '\r', DOWN = '\x1b[B', TAB = '\t';

async function start(o = {}, over = {}) {
  const repo = tempRepo({ 'src/a.js': '1\n' }), store = new Store(), log = [];
  const team = new Team(structuredClone(DEFAULTS), repo.dir, store, 'ask', () => Object.fromEntries(V.map((v) => { const a = new FakeAgent(v, brain(over), log); a.auth = async () => (v === 'gemini' && o.out ? { installed: true, signedIn: false, subscription: false } : { installed: true, signedIn: true, subscription: true, plan: `plan-of-${v}` }); return [v, a]; })));
  team.on('event', (e) => { if (e.t === 'tick') store.changed(); else store.add(e); });
  const left = [], ctx = { team, store, yolo: false, leave: (r) => left.push(r), clear: () => store.restart(), say: (text) => store.add({ t: 'msg', who: 'trio', text }, false), note: (level, text) => store.add({ t: 'notice', level, text }, false), chats: { list: () => [], open() {}, fresh() {}, find: () => [], where: '' } };
  const history = [], term = await open(h(App, { ctx, history }), o);
  opened.push({ term, team });
  return { term, team, store, log, left, history, repo };
}

test('the start screen shows who is ready, what each one does and how to log in, until you say something', async () => {
  const { term, team } = await start({ out: true });
  await term.see(/checking/); await team.refreshAuth(); await term.see(/ready · plan-of-claude/);
  const s = term.text(); assert.match(s, /\/login gemini/); assert.match(s, /manager/); assert.match(s, /advisor/); assert.match(s, /\/team whole team/);
  await term.key('h', 'i', ENTER); await term.see(/Claude +manager[\s\S]*hello/); assert.doesNotMatch(term.text(), /plan-of-claude/);
  term.close();
});

test('the menu runs the command you typed out, and never one it only guessed', async () => {
  assert.equal(picks('/mode')[0].text, '/mode', 'not /model, which starts with the same letters'); assert.equal(picks('/')[0].open, true);
  const guess = picks('/branch'); assert.ok(guess.some((x) => x.text === '/merge')); assert.ok(guess.every((x) => x.open));
  assert.deepEqual(picks('@g').map((x) => x.text), ['@gpt', '@gemini']); assert.deepEqual(picks('fix the cart'), []); assert.deepEqual(picks('/team build'), []);
  const { term, team, history } = await start();
  await term.key(...'/mode', ENTER); await term.see(/Which mode\?/); await wait(700); await term.key(DOWN, ENTER); await wait(100); assert.equal(team.gate.mode, 'ask');
  await term.key(...'/branch', ENTER); await term.see(/❯ \/merge/); assert.ok(!history.includes('/merge'), 'filled in, not run');
  await term.key('\x15', '@', 'g', 'e', TAB); assert.match(term.text(), /@gemini/);
  term.close();
});

test('"?" shows the keys on an empty line and is a normal letter inside a message', async () => {
  const { term } = await start();
  await term.key('?'); await term.see(/Shift\+Tab +switch the mode/); await term.key('w'); assert.doesNotMatch(term.text(), /switch the mode/); await term.key('h', 'y', '?'); assert.match(term.text(), /❯ why\?/);
  term.close();
});

test('a risky question is marked, starts on No, and ignores keys you were already typing', async () => {
  const { term, store } = await start(); let answer;
  void store.approve({ vendor: 'gpt', label: 'chat', kind: 'command', title: 'git push', command: 'git push origin main' }, { risky: 'sends your work to a server', canRemember: false }).then((a) => { answer = a; });
  await term.see(/Careful/); await term.key('y'); assert.equal(answer, undefined, 'too early, so it does not count');
  const s = term.text(); assert.match(s, /\$ git push origin main/); assert.match(s, /this sends your work to a server/); assert.match(s, /❯ n +No/); assert.match(s, /press the letter/);
  await wait(700); await term.key('y'); assert.equal(answer.allow, true); await term.see(/Allowed: git push/);
  term.close();
});

test('a team run shows its step, its progress and who does what, also in a small window', async () => {
  assert.deepEqual(['1. Ideas', '6. Building', 'Building', '7. Final check', 'Final review', 'Continuing: x'].map(stepOf), [0, 5, 5, 6, 6, -1]);
  let go; const hold = new Promise((r) => { go = r; });
  const { term, team } = await start({ columns: 60, rows: 24 }, { T2: async () => { await hold; return undefined; }, T3: async () => { await hold; return undefined; } });
  await team.refreshAuth(); void team.start(() => team.team('Build a shop'));
  await term.see(/Build this\?/, 15000); assert.match(term.text(), /▸ Agree +step 5 of 7/); assert.match(term.text(), /3\. One plan +Claude decides/); await wait(700); await term.key(ENTER);
  for (let i = 0; i < 3 && !/of 3 tasks/.test(term.text()); i++) { await wait(900); if (/Correct\?|not committed/.test(term.text())) await term.key(ENTER); }
  await term.see(/1 of 3 tasks/, 20000); await term.see(/T2 +Cart +Claude +building/);
  const live = term.text().split('\n').slice(-16); assert.ok(live.every((l) => [...l].length <= 60), 'nothing runs over the edge');
  go(); await term.see(/Bring the result/, 30000); assert.match(term.text(), /src\/pay\.js +\| 1 \+/);
  team.stop(); term.close();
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
    await term.key(`\x1b[200~${'a long line of pasted text '.repeat(20)}\n${'x\n'.repeat(40)}end\x1b[201~`); await wait(100); fits('a long paste'); assert.match(term.text(), /end/); assert.match(term.text(), /line \d+ of \d+/); await term.key('\x15');
    void store.approve({ vendor: 'gpt', label: 'T1', kind: 'edit', title: 'src/a.js', detail: diff }, { risky: 'changes a file outside the project', canRemember: true, always: 'file changes' }); await term.see(/Careful/); await wait(100); fits('a risky change'); assert.match(term.text(), /more lines/); assert.match(term.text(), /❯ n +No/);
    go(); team.stop(); store.cancelAll();
    void store.choose('Which one?', Array.from({ length: 40 }, (_, i) => ({ key: String(i + 1), label: `Model ${i}` }))).catch(() => {}); await term.see(/Type to search/); await wait(100); fits('a long list');
  }));
});

test('a long message shows the part around the cursor', () => {
  const v = visible('one\ntwo\n' + 'x'.repeat(25), 4, 10, 3); assert.deepEqual(v.rows.map((r) => r.text), ['one', 'two', 'xxxxxxxxxx']); assert.deepEqual(v.rows.map((r) => r.at), [false, true, false]); assert.equal(v.all, 5);
  assert.deepEqual(visible('x'.repeat(20), 10, 10, 3).rows.map((r) => r.at), [false, true]); assert.deepEqual(visible('', 0, 10, 3).rows, [{ text: '', from: 0, at: true }]);
  assert.equal(picks('/quit')[0].text, '/exit'); assert.ok(!picks('/quit')[0].open, 'one Enter is enough');
});

test('colours: three team colours, and none at all with NO_COLOR', () => {
  assert.equal(blend(0).toLowerCase(), '#e08a6b'); assert.equal(blend(1).toLowerCase(), '#5b95f5');
  const ui = new URL('../dist/ui/', import.meta.url).href, code = `await import('${ui}nocolor.js'); const { renderToString } = await import('ink'); const { createElement } = await import('react'); const { Md } = await import('${ui}markdown.js'); process.stdout.write(renderToString(createElement(Md, { text: '# Hi\\n- \`x\`' })) + '|' + process.env.FORCE_COLOR);`;
  const show = (env) => { const e = { ...process.env, ...env }; for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k]; return execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: e, encoding: 'utf8' }); };
  const off = show({ NO_COLOR: '1', FORCE_COLOR: undefined }); assert.ok(!off.includes('\x1b[38'), JSON.stringify(off)); assert.match(off, /Hi[\s\S]*• x[\s\S]*\|undefined$/, 'the programs trio starts do not get the switch');
  assert.ok(show({ NO_COLOR: undefined, FORCE_COLOR: '3' }).includes('\x1b[38'));
  assert.equal(paint('#5b95f5', 'Gemini', { isTTY: true, getColorDepth: () => 24 }), '\x1b[1;38;2;91;149;245mGemini\x1b[0m');
  for (const out of [{ isTTY: false, getColorDepth: () => 24 }, { isTTY: true, getColorDepth: () => 1 }]) assert.equal(paint('#5b95f5', 'Gemini', out), 'Gemini');
});
