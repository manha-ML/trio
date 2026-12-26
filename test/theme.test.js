// The colours: what they may be, how readable they are, and that nothing else gets onto the screen.
process.env.FORCE_COLOR = '3'; delete process.env.NO_COLOR; process.env.WT_SESSION ??= 'test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
process.env.TRIO_HOME = mkdtempSync(join(tmpdir(), 'theme-home-'));
await import('../dist/ui/load.js');
const { DEPTH, depthOf } = await import('../dist/ui/depth.js');
const theme = await import('../dist/ui/theme.js');
const { createElement: h } = await import('react');
const { App } = await import('../dist/ui/app.js');
const { Store } = await import('../dist/ui/store.js');
const { COMMANDS } = await import('../dist/ui/commands.js');
const { recolour, spans } = await import('../dist/ui/ansi.js');
const { language, tokens } = await import('../dist/ui/code.js');
const { applyTheme, askTerminal, fromEnv, lateAnswer } = await import('../dist/ui/background.js');
const { DEFAULTS, Team, V, brain } = await import('./helpers/shop.js');
const { FakeAgent, tempRepo } = await import('./helpers/fake-team.js');
const { open, plain, wait } = await import('./helpers/terminal.js');
const { BASIC, TONES, codeOf, contrast, fromCode, hexOf, hue, setDepth, setScheme, toCode } = theme;
const repo = fileURLToPath(new URL('..', import.meta.url)), SCHEMES = ['dark', 'light'];
const banned = (hex) => { const x = hue(hex); return x !== null && x >= 225 && x <= 345; };
const mode = (scheme, depth) => { setScheme(scheme); setDepth(depth); };
const opened = []; after(() => { for (const x of opened) { x.team.stop(); x.term.close(); } });

test('no colour is purple, violet, magenta or pink, in full colour and in 256 colours', () => {
  assert.equal(DEPTH, 24); assert.ok(TONES.length > 60);
  for (const s of SCHEMES) for (const t of TONES) { assert.ok(!banned(hexOf(t, s)), `${t} ${s}`); const n = codeOf(t, s); if (n !== null) assert.ok(!banned(fromCode(n)), `${t} ${s} ${n}`); }
  // Any colour a tool can send ends on a code that is not purple either.
  for (let i = 0; i < 4096; i++) { const hex = theme.toHex([i >> 8, (i >> 4) & 15, i & 15].map((v) => v * 17)); assert.ok(!banned(fromCode(toCode(hex))), hex); }
});

const BACKS = ['bgApp', 'bgPanel', 'bgHover', 'bgSelected', 'bgAdded', 'bgRemoved'];
const FILLS = ['buttonMain', 'buttonApprove', 'buttonDeny'].flatMap((b) => [b, `${b}Hover`, `${b}Pressed`]);
/** Weaker on purpose: switched-off things and line numbers. Not text: frames. Not a text on our backgrounds: text on filled things, and black, which is shown as bright black. */
const EXEMPT = ['textDisabled', 'buttonDisabledText', 'codeLineNumber', 'border', 'borderFocused', 'buttonText', 'codeMatchText', 'ansiBlack'];
const TEXTS = TONES.filter((t) => !BACKS.includes(t) && !FILLS.includes(t) && !EXEMPT.includes(t) && !['buttonDisabled', 'codeMatch'].includes(t));
test('every text can be read on every background it stands on', () => {
  assert.ok(TEXTS.length > 40);
  const ok = (a, b, what) => { const c = contrast(a, b); assert.ok(c >= 4.5, `${what}: ${c.toFixed(2)}`); };
  for (const s of SCHEMES) {
    for (const t of TEXTS) for (const b of BACKS) ok(hexOf(t, s), hexOf(b, s), `${s} ${t} on ${b}`);
    for (const b of FILLS) ok(hexOf('buttonText', s), hexOf(b, s), `${s} text on ${b}`);
    ok(hexOf('codeMatchText', s), hexOf('codeMatch', s), `${s} search match`);
    // 256 colours: no tinted backgrounds, and on a chosen row only the main text colour.
    const c = (t) => fromCode(codeOf(t, s));
    assert.equal(codeOf('bgAdded', s), null); assert.equal(codeOf('bgRemoved', s), null);
    for (const t of TEXTS) for (const b of ['bgApp', 'bgPanel']) ok(c(t), c(b), `256 ${s} ${t} on ${b}`);
    ok(c('textMain'), c('bgSelected'), `256 ${s} chosen row`); for (const b of FILLS) ok(c('buttonText'), c(b), `256 ${s} text on ${b}`); ok(c('codeMatchText'), c('codeMatch'), `256 ${s} search match`);
  }
});

/** Every colour and style on screen, checked against the theme. Returns the tones it saw. */
function inTheme(raw, what) {
  const { scheme, depth } = theme.theme(), seen = new Set();
  const known = new Map(TONES.map((t) => [depth === 24 ? hexOf(t) : String(codeOf(t)), t]));
  for (const [, body] of raw.matchAll(/\x1b\[([\d;:]*)m/g)) {
    const c = body.split(/[;:]/).map(Number);
    for (let i = 0; i < c.length; i++) {
      if (c[i] === 38 || c[i] === 48) {
        const v = c[i + 1] === 2 ? theme.toHex(c.slice(i + 2, i + 5)).toUpperCase() : String(c[i + 2]);
        assert.equal(c[i + 1], depth === 24 ? 2 : 5, `${what}: wrong kind of colour ${body}`);
        const t = known.get(v) ?? known.get(v.toLowerCase()); assert.ok(t, `${what} (${scheme}): ${v} is not in the theme`); seen.add(v); i += c[i + 1] === 2 ? 4 : 2;
      } else assert.ok([0, 1, 3, 4, 7, 9, 22, 23, 24, 27, 29, 39, 49].includes(c[i]), `${what}: ${body} uses the terminal's own colours`);
    }
  }
  return seen;
}
const DIFF = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,2 +1,2 @@\n const a = 1;\n-return "x"; // old\n+return a + 2;';
test('only theme colours reach the screen: chat, lists, questions, changes, a team at work', async () => {
  for (const [scheme, depth] of [['dark', 24], ['light', 24], ['dark', 8]]) {
    mode(scheme, depth);
    let go; const hold = new Promise((r) => { go = r; }), dir = tempRepo({ 'src/a.js': '1\n' }).dir, store = new Store(), log = [];
    const team = new Team(structuredClone(DEFAULTS), dir, store, 'ask', () => Object.fromEntries(V.map((v) => { const a = new FakeAgent(v, brain({ T2: async () => { await hold; return undefined; } }), log); a.auth = async () => ({ installed: true, signedIn: v !== 'gemini', subscription: v !== 'gemini', plan: 'Max' }); return [v, a]; })));
    team.on('event', (e) => store.hear(e));
    const ctx = { team, store, yolo: false, leave() {}, clear() {}, say: (text) => store.add({ t: 'msg', who: 'trio', text }, false), note: (level, text) => store.add({ t: 'notice', level, text }, false), chats: { list: () => [], open() {}, fresh() {}, find: () => [], where: '' } };
    const term = await open(h(App, { ctx, history: [] }), { columns: 100, rows: 45 }), at = (x) => inTheme(term.raw(), `${x}, ${depth}`); opened.push({ term, team });
    at('start'); await team.refreshAuth(); await term.see(/✓ ready/); assert.match(term.text(), /! \/login gemini/); at('start screen');
    await term.key('?'); at('keys'); await term.key('?', '/'); at('menu'); await term.key('\x15', '@'); at('AIs'); await term.key('g', 'p', 't', ' ', 'x'); at('to one AI'); await term.key('\x15', '!', 'x'); at('own command'); await term.key('\x15');
    for (const level of ['info', 'ok', 'warn', 'error']) store.add({ t: 'notice', level, text: 'a \x1b[35mnotice\x1b[0m' });
    store.add({ t: 'tool', who: 'gpt', label: 'T1', text: 'runs \x1b[95mls\x1b[0m' }); store.add({ t: 'raw', text: DIFF }); store.add({ t: 'raw', text: ' src/a.js | 2 +-' }); store.add({ t: 'raw', text: 'x \x1b[35mpurple\x1b[0m \x1b[2mquiet\x1b[0m \x1b[7mswapped\x1b[0m' });
    store.add({ t: 'msg', who: 'claude', role: 'manager', text: '# Hi\n**b** *i* `c` [l](http://x)\n- one\n1. two\n> three\n---\n```js\nconst a = /x/g; // y\n```\n```\nplain\n```\n```diff\n+a\n-b\n```\n\x1b[1;35mpurple\x1b[0m' });
    await wait(200); const seen = at('chat'); assert.ok(seen.size > 12); assert.match(term.text(), /Claude \(manager\)/); if (depth === 24) assert.ok(seen.has(hexOf('bgAdded').toUpperCase()));
    void store.approve({ vendor: 'claude', label: 'chat', kind: 'edit', title: 'src/a.js', detail: '- const a = 1;\n+ const a = 2;' }, { canRemember: true, always: 'file edits' }); await term.see(/wants to change/); at('a change'); await wait(700); await term.key('y'); await wait(100);
    void store.approve({ vendor: 'gpt', label: 'chat', kind: 'command', title: 'x', command: 'git push \x1b[8mhidden' }, { risky: 'sends your work to a server', canRemember: false }); await term.see(/▲ Careful/); at('a risky command'); assert.match(term.text(), /git push \\x1b\[8mhidden/, 'nothing can hide in what you allow'); await wait(700); await term.key('y'); await wait(100);
    void store.choose('Which model?', Array.from({ length: 14 }, (_, i) => ({ key: String(i + 1), label: `Model ${i}` }))); await term.see(/Type to search/); await wait(700); await term.key('1', '3'); at('a search'); await term.key('\r'); await wait(100);
    void team.start(() => team.team('Build a shop')); await term.see(/Build this\?/, 20000); at('the plan'); await wait(700); await term.key('\r');
    for (let i = 0; i < 20 && !/of 3 tasks/.test(term.text()); i++) { await wait(700); at('the build'); if (/Correct\?|not committed/.test(term.text())) await term.key('\r'); }
    await term.see(/of 3 tasks/); at('the build'); go(); team.stop(); store.cancelAll(); term.close(); await wait(100);
  }
  mode('dark', 24);
});

test("another tool's purple comes out as orange, its other colours as trio's", () => {
  const look = (text) => spans(text)[0][0], code = (n) => `ansi256(${n})`;
  for (const s of SCHEMES) {
    mode(s, 24);
    BASIC.forEach((t, i) => { if (i === 0 && s === 'dark') return; assert.equal(look(`\x1b[${i < 8 ? 30 + i : 82 + i}mx`).color, hexOf(t), t); assert.equal(look(`\x1b[38;5;${i}mx`).color, hexOf(t)); assert.equal(look(`\x1b[${i < 8 ? 40 + i : 92 + i}mx`).backgroundColor, hexOf(t)); });
    const orange = hexOf('ansiMagenta'), h2 = hue(orange); assert.ok(h2 > 15 && h2 < 45, 'orange');
    for (const c of ['35', '1;35', '38;5;5', '38;5;129', '38;5;201', '38;2;160;80;240', '38:2::160:80:240', '38;2;255;105;180', '58;2;1;2;3;35', '4:3;35', '38;5;58;35']) assert.equal(look(`\x1b[${c}mx`).color, orange, c);
    assert.equal(look('\x1b[48;2;160;80;240mx').backgroundColor, orange);
    assert.equal(look('\x1b[38;2;20;200;120mx').color.toLowerCase(), theme.toHex([20, 200, 120]), 'other full colours stay');
    assert.equal(look('\x1b[38;2;120;120;125mx').color, theme.toHex([120, 120, 125]), 'a grey is not purple');
  }
  mode('dark', 8); assert.equal(look('\x1b[35mx').color, code(codeOf('ansiMagenta'))); assert.equal(look('\x1b[38;2;160;80;240mx').color, code(codeOf('ansiMagenta')));
  mode('dark', 4); assert.deepEqual(look('\x1b[35mx'), { text: 'x' }, 'with 16 colours the terminal decides what magenta is, so it is left out');
  mode('dark', 24);
  // A colour that runs over a line end, and codes that are not about colour.
  assert.equal(spans('\x1b[35ma\nb\x1b[0mc')[1][0].color, hexOf('ansiMagenta')); assert.equal(spans('\x1b[35ma\nb\x1b[0mc')[1][1].color, undefined);
  assert.equal(spans('\x1b]0;title\x07\x1b[2Ja\x1b[8mb').flat().map((x) => x.text).join(''), 'ab');
  for (const [a, b] of [['30', '40'], ['34', '44'], ['37', '47'], ['31', '42'], ['97', '43']]) { const x = look(`\x1b[${a};${b}mx`); assert.ok(contrast(x.color, x.backgroundColor) >= 4.5, `${a} on ${b}`); }
  assert.ok(!recolour('\x1b[35mx\x1b[0m', true).includes('[35m')); assert.equal(recolour('\x1b[35mx\x1b[0m', false), '\x1b[35mx\x1b[0m', 'files and pipes get it unchanged');
});

const sample = (env, ...args) => { const e = { ...process.env, ...env }; for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k]; return execFileSync(process.execPath, ['scripts/theme-sample.js', ...args], { cwd: repo, env: e, encoding: 'utf8' }); };
test('the sample screen starts with full colour, 256 colours and NO_COLOR, and always shows the signs', () => {
  for (const [env, args, scheme, depth] of [[{}, ['dark'], 'dark', 24], [{}, ['light'], 'light', 24], [{}, ['dark', '--256'], 'dark', 8], [{}, ['light', '--256'], 'light', 8], [{ NO_COLOR: '1', FORCE_COLOR: undefined }, [], 'dark', 0]]) {
    const out = sample(env, ...args), what = `${scheme} ${depth}`; mode(scheme, depth);
    for (const sign of ['✓', '!', '▲', '✗', 'running', '▌', '(manager)', '+  const', '-  return']) assert.ok(plain(out).includes(sign), `${what}: ${sign}`);
    if (!depth) { assert.ok(!out.includes('\x1b'), 'no colour at all'); continue; }
    const seen = inTheme(out, what);
    for (const t of TONES.filter((x) => !/^(ansi|bgHover)/.test(x))) { const c = codeOf(t), v = depth === 24 ? hexOf(t).toUpperCase() : String(c); assert.ok(seen.has(v) || (depth === 8 && c === null), `${what} shows ${t}`); }
  }
  mode('dark', 24);
});
test('what a terminal can show is checked, not guessed', () => {
  const out = (n, isTTY = true) => ({ isTTY, getColorDepth: () => n });
  assert.deepEqual([1, 4, 8, 24].map((n) => depthOf({}, out(n))), [0, 4, 8, 24]); assert.equal(depthOf({}, out(24, false)), 0);
  assert.equal(depthOf({ NO_COLOR: '1' }, out(24)), 0); assert.equal(depthOf({ NO_COLOR: '' }, out(24)), 24); assert.equal(depthOf({ NO_COLOR: '1', FORCE_COLOR: '3' }, out(24)), 0); assert.equal(depthOf({ FORCE_COLOR: '2' }, out(1, false)), 8);
});

test('one file holds every colour', () => {
  const files = ['src', 'scripts', 'test'].flatMap((d) => readdirSync(join(repo, d), { recursive: true }).map((f) => join(d, String(f)))).filter((f) => /\.(tsx?|js)$/.test(f) && !/ui[\\/]theme\.ts$/.test(f));
  assert.ok(files.length > 30);
  for (const f of files) {
    const text = readFileSync(join(repo, f), 'utf8');
    assert.doesNotMatch(text, /['"`]#(?:[\da-f]{3}|[\da-f]{6})\b['"`]/i, f);
    if (f.startsWith('src')) { assert.doesNotMatch(text, /dimColor|(?:color|backgroundColor|borderColor)=(?:"|\{')|\bchalk\b/i, f); assert.doesNotMatch(text, /\\x1b\[[\d;]*(?:3[0-7]|9[0-7]|4[0-7]|38|48)[\d;]*m/, f); }
  }
});

test('code keeps every character, and gets its colours by what it is', () => {
  for (const f of readdirSync(join(repo, 'src'), { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f)).concat('../README.md', '../package.json', '../tsconfig.json')) {
    const text = readFileSync(join(repo, 'src', f), 'utf8');
    for (const lang of ['ts', 'py', 'sh', 'json', 'yaml', 'css', 'html', 'sql', 'rb', 'ps1', '']) { const t = Date.now(); assert.equal(tokens(text, language(lang)).map((x) => x.text).join(''), text, `${f} as ${lang}`); assert.ok(Date.now() - t < 1500, `${f} as ${lang} is slow`); }
  }
  const at = (code, lang, word) => tokens(code, language(lang)).find((t) => t.text.trim() === word)?.tone;
  const ts = 'export function total(items: Item[]) { // sum\n  @cached\n  return items.map((x) => x.price * 2.5) ?? null ?? "a" ?? /b/g; }';
  for (const [w, t] of [['export function', 'codeKeyword'], ['total', 'codeFunction'], ['Item', 'codeType'], ['// sum', 'codeComment'], ['@cached', 'codeSpecial'], ['price', 'codeProperty'], ['2.5', 'codeNumber'], ['null', 'codeNumber'], ['"a"', 'codeString'], ['/b/g', 'codeSpecial'], ['map', 'codeFunction']]) assert.equal(at(ts, 'ts', w), t, w);
  assert.equal(at('a = b / c / d', 'js', '/ c /'), undefined, 'a division is not a pattern'); assert.ok(!tokens('a = b / c / d', language('js')).some((t) => t.tone === 'codeSpecial'));
  assert.equal(at('# note\ndef add(a): return True', 'py', '# note'), 'codeComment'); assert.equal(at('def add(a): return True', 'src/x.py', 'add'), 'codeFunction'); assert.equal(at('{"a": "b"}', 'json', '"a"'), 'codeProperty'); assert.equal(at('{"a": "b"}', 'json', '"b"'), 'codeString');
  assert.equal(at('SELECT id FROM users', 'sql', 'SELECT'), 'codeKeyword'); assert.equal(at('port: 80', 'yaml', 'port'), 'codeProperty'); assert.equal(language('made-up'), null);
  assert.deepEqual(tokens('x = 1', null), [{ text: 'x = 1', tone: 'textMain' }]);
});

function terminal(answers, { tty = true } = {}) {
  const stdin = Object.assign(new EventEmitter(), { isTTY: tty, raw: false, back: '', setRawMode(on) { this.raw = on; }, resume() {}, pause() {}, unshift(b) { this.back += String(b); } }), sent = [];
  return { stdin, stdout: { isTTY: tty, write(s) { sent.push(s); for (const [ms, a] of answers) setTimeout(() => stdin.emit('data', Buffer.from(a)), ms); return true; } }, sent };
}
test('a light terminal is noticed, costs no waiting when it cannot say, and gives your keys back', async () => {
  const END = '\x1b[?61;6c', ask = async (answers, o) => { const t = terminal(answers, o), from = Date.now(); const got = await askTerminal(t.stdin, t.stdout, 400); return { got, ms: Date.now() - from, ...t }; };
  assert.equal((await ask([[5, '\x1b]11;rgb:ffff/ffff/ffff\x07' + END]])).got, 'light'); assert.equal((await ask([[5, '\x1b]11;rgb:1e1e/1e1e/2e2e\x1b\\'], [15, END]])).got, 'dark'); assert.equal((await ask([[5, '\x1b]11;rgb:f'], [10, 'f/ff/ff\x07'], [15, END]])).got, 'light');
  const silent = await ask([[5, END]]); assert.equal(silent.got, null); assert.ok(silent.ms < 350, `${silent.ms} ms`); assert.equal(silent.stdin.raw, false);
  const typed = await ask([[5, 'hi'], [10, END]]); assert.equal(typed.stdin.back, 'hi'); assert.equal((await ask([])).got, null);
  const pipe = await ask([], { tty: false }); assert.equal(pipe.got, null); assert.equal(pipe.sent.length, 0);
  assert.equal(fromEnv({ COLORFGBG: '0;15' }), 'light'); assert.equal(fromEnv({ COLORFGBG: '15;0' }), 'dark'); assert.equal(fromEnv({}), null);
});
test('/theme forces light or dark and is kept, and a late answer from the terminal is not typed text', async () => {
  const { loadConfig } = await import('../dist/core/config.js');
  const dir = tempRepo({ 'a.js': '1\n' }).dir, store = new Store(), team = new Team(loadConfig(), dir, store, 'ask', () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, brain(), [])]))), notes = [];
  const c = { team, store, note: (l, t) => { notes.push([l, t]); } }, cmd = COMMANDS.find((x) => x.name === 'theme');
  await cmd.run(c, 'light'); assert.equal(theme.theme().scheme, 'light'); assert.equal(loadConfig().theme, 'light'); await cmd.run(c, 'pink'); assert.equal(notes.at(-1)[0], 'error'); assert.equal(theme.theme().scheme, 'light');
  await cmd.run(c, 'dark'); assert.equal(applyTheme(loadConfig().theme), 'dark'); await cmd.run(c, 'auto'); assert.equal(loadConfig().theme, 'auto');
  const term = await open(h(App, { ctx: { ...c, yolo: false, chats: { list: () => [] } }, history: [] })); opened.push({ term, team });
  await term.key('a', '\x1b]11;rgb:ffff/ffff/ffff\x07', '\x1b[?61;6;7c', 'b'); assert.match(term.text(), /❯ ab/); assert.doesNotMatch(term.text(), /rgb|61;/);
  assert.ok(lateAnswer(']11;rgb:ffff/ffff/ffff')); assert.ok(!lateAnswer('11 rgb'));
  mode('dark', 24);
});
