// The login menu: pick 1, 2 or 3, sign in, pick from the rest, or skip. No real account or browser is used.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FakeAgent, ScriptHost, tempHome } from './helpers/fake-team.js';
const HOME = tempHome();
const { Team } = await import('../dist/engine/team.js');
const { DEFAULTS } = await import('../dist/core/config.js');
const { logOutMenu, signIn } = await import('../dist/ui/signin.js');
const { LOGIN } = await import('../dist/agents/login.js');
const { submit } = await import('../dist/ui/commands.js');
const V = ['claude', 'gpt', 'gemini'];
const OUT = { installed: true, signedIn: false, subscription: false };
const IN = { installed: true, signedIn: true, subscription: true, plan: 'pro' };

/** "answers" are typed one after another. Signing in works, unless "login" says otherwise. */
function make(state, answers, o = {}) {
  const auth = structuredClone(state), said = [], asked = [], opened = [], installed = [];
  const team = new Team(structuredClone(DEFAULTS), tmpdir(), new ScriptHost(), 'ask', () => Object.fromEntries(V.map((v) => { const a = new FakeAgent(v, () => '', []); a.auth = async () => auth[v]; return [v, a]; })));
  const io = {
    say: (t) => said.push(t),
    ask: async (q) => { asked.push(q); assert.ok(answers.length, `asked too often: ${q}`); return answers.shift(); },
    install: async (list) => { installed.push(list.join()); const bad = {}; for (const v of list) { const x = o.install?.(v) ?? OUT; if (typeof x === 'string') bad[v] = x; else auth[v] = x; } return bad; },
    login: async (v) => { opened.push(v); auth[v] = o.login ? o.login(v, opened.length) : IN; },
  };
  return { team, io, opened, installed, asked, answers, text: () => said.join('\n'), menus: () => said.filter((x) => x.includes('Which account')) };
}
const saved = () => JSON.parse(readFileSync(join(HOME, 'config.json'), 'utf8'));

test('pick any account first; the menu shrinks to the ones that are left, and the last number skips', async () => {
  const t = make({ claude: OUT, gpt: OUT, gemini: OUT }, ['2', '2', '2']);
  await signIn(t.team, t.io);
  assert.deepEqual(t.opened, ['gpt', 'gemini']);
  const [a, b, c] = t.menus();
  assert.match(a, /log in to first\?\n {2}1 {2}Claude \(Claude Pro or Max\).*\n {2}2 {2}GPT .*\n {2}3 {2}Gemini .*\ntrio needs at least one of these/); assert.doesNotMatch(t.text(), /recommended|manages/i, 'you choose, trio pushes nobody'); assert.doesNotMatch(a, /Skip/, 'the very first account is needed');
  assert.match(b, /log in to next\?\n {2}1 {2}Claude .*\n {2}2 {2}Gemini .*\n {2}3 {2}Skip, log in later/);
  assert.match(c, /1 {2}Claude .*\n {2}2 {2}Skip, log in later/);
  assert.match(t.text(), /type \/login in trio/);
  assert.equal(saved().onboarded, true, 'skipping must not bring the welcome back every time');
});
test('accounts that are ready are not offered, and with all three ready nothing is asked', async () => {
  const one = make({ claude: IN, gpt: IN, gemini: OUT }, ['1']);
  await signIn(one.team, one.io);
  assert.deepEqual(one.opened, ['gemini']); assert.match(one.menus()[0], /next\?\n {2}1 {2}Gemini .*\n {2}2 {2}Skip/); assert.match(one.text(), /All your accounts are ready/);
  const all = make({ claude: IN, gpt: IN, gemini: IN }, []);
  await signIn(all.team, all.io);
  assert.deepEqual(all.asked, []); assert.deepEqual(all.opened, []);
});
test('a wrong key asks again, a failed login stays in the menu, and a closed keyboard ends it', async () => {
  const t = make({ claude: OUT, gpt: IN, gemini: IN }, ['', '9', '0', 'x', '1', '1'], { login: (v, n) => (n === 1 ? OUT : IN) });
  await signIn(t.team, t.io);
  assert.deepEqual(t.opened, ['claude', 'claude']); assert.match(t.text(), /Claude is not ready: sign-in was not finished/); assert.equal(t.answers.length, 0);
  const gone = make({ claude: OUT, gpt: OUT, gemini: OUT }, [null]);
  await signIn(gone.team, gone.io);
  assert.deepEqual(gone.opened, []); assert.equal(gone.asked.length, 1);
});
const NONE = { installed: false, signedIn: false, subscription: false };
test('missing programs are fetched together, without a question, before the menu; then a number only opens the login', async () => {
  const t = make({ claude: NONE, gpt: NONE, gemini: NONE }, ['1', '3']);
  assert.equal(await signIn(t.team, t.io), true);
  assert.deepEqual(t.installed, ['claude,gpt,gemini'], 'all in one go'); assert.deepEqual(t.opened, ['claude']); assert.ok(t.asked.every((q) => /^Type a number/.test(q)), t.asked.join());
  assert.ok(t.text().indexOf('Getting the official programs of Claude, GPT and Gemini') < t.text().indexOf('Which account')); assert.doesNotMatch(t.text(), /not installed yet|npm install/);
  const some = make({ claude: IN, gpt: NONE, gemini: NONE }, ['2']); some.team.cfg.members.gemini.enabled = false;
  await signIn(some.team, some.io); assert.deepEqual(some.installed, ['gpt'], 'nothing for an AI you switched off'); assert.match(some.text(), /official program of GPT/);
  const named = make({ claude: NONE, gpt: NONE, gemini: NONE }, []); await signIn(named.team, named.io, 'gemini'); assert.deepEqual(named.installed, ['gemini'], 'only the one you named'); assert.deepEqual(named.opened, ['gemini']);
  const own = make({ claude: IN, gpt: IN, gemini: NONE }, ['1', '2']); own.team.cfg.commands = { gemini: ['/my/agy', 'acp'] };
  await signIn(own.team, own.io); assert.deepEqual(own.installed, [], 'a command of your own is yours'); assert.match(own.text(), /Your settings start it with: \/my\/agy acp/);
});
test('a program that cannot be fetched does not stop the others, and picking it tries again', async () => {
  let n = 0; const t = make({ claude: NONE, gpt: NONE, gemini: NONE }, ['2', '2', '3'], { install: (v) => (v === 'gpt' && ++n < 3 ? 'no space left' : OUT) });
  await signIn(t.team, t.io);
  assert.deepEqual(t.installed, ['claude,gpt,gemini', 'gpt', 'gpt']); assert.deepEqual(t.opened, ['gpt'], 'no login without the program'); assert.match(t.text(), /GPT could not be installed: no space left\nPick it again to try again, or do it yourself: npm install -g @openai\/codex/); assert.match(t.menus()[0], /GPT .*not installed yet/); assert.equal(n, 3);
});
test('naming one account logs in to that one only, and asks before replacing a login', async () => {
  const t = make({ claude: OUT, gpt: OUT, gemini: OUT }, []);
  await signIn(t.team, t.io, 'gemini');
  assert.deepEqual(t.opened, ['gemini']); assert.equal(t.menus().length, 0);
  const keep = make({ claude: IN, gpt: IN, gemini: IN }, ['n']);
  await signIn(keep.team, keep.io, 'claude'); assert.deepEqual(keep.opened, []);
  const swap = make({ claude: IN, gpt: IN, gemini: IN }, ['y']);
  await signIn(swap.team, swap.io, 'claude'); assert.deepEqual(swap.opened, ['claude']);
  const off = make({ claude: IN, gpt: IN, gemini: OUT }, []); off.team.cfg.members.gemini.enabled = false;
  await signIn(off.team, off.io, 'gemini'); assert.deepEqual(off.opened, ['gemini']); assert.equal(saved().members.gemini.enabled, true);
});

test('the first setup needs one account: it cannot be skipped, whatever you type, and is asked again next time', async () => {
  const t = make({ claude: OUT, gpt: OUT, gemini: OUT }, ['4', 'skip', '', '1', '1', '3'], { login: (v, n) => (n === 1 ? OUT : IN) }); // the first login fails
  assert.equal(await signIn(t.team, t.io), true); assert.deepEqual(t.opened, ['claude', 'claude']); assert.match(t.text(), /cannot be skipped/); assert.equal(t.menus().filter((m) => !m.includes('Skip')).length, 5); assert.match(t.menus().at(-1), /3 {2}Skip, log in later/, 'the others can wait');
  const closed = make({ claude: OUT, gpt: OUT, gemini: OUT }, [null]); assert.equal(await signIn(closed.team, closed.io), false); assert.equal(closed.team.cfg.onboarded, false); assert.match(closed.text(), /No account yet/);
  const off = make({ claude: OUT, gpt: OUT, gemini: OUT }, ['3', '3']); off.team.cfg.members.gemini.enabled = false; assert.equal(await signIn(off.team, off.io), true); assert.deepEqual(off.opened, ['gemini'], 'one you switched off is offered too'); assert.equal(off.team.cfg.members.gemini.enabled, true);
  const later = make({ claude: OUT, gpt: OUT, gemini: OUT }, ['4']); later.team.cfg.onboarded = true; assert.equal(await signIn(later.team, later.io), false); assert.deepEqual(later.opened, [], 'only the first setup insists');
});
test('an account that only did not answer in time is looked at again before you are sent to the browser', async () => {
  const t = make({ claude: { ...OUT, noAnswer: true }, gpt: OUT, gemini: OUT }, ['1', '3']); let n = 0; t.team.agents.claude.auth = async () => (n++ ? IN : { ...OUT, noAnswer: true });
  assert.equal(await signIn(t.team, t.io), true); assert.deepEqual(t.opened, []); assert.match(t.text(), /Checking again/);
});

/** Signing out with a stand-in for the vendors' programs: "stays" is an account whose program fails. */
function out(state, answers = [], stays = '') {
  const t = make(state, answers), ran = []; t.team.cfg.commands = { gpt: ['my-codex', '--profile', 'x'] };
  const now = structuredClone(state); for (const v of V) t.team.agents[v].auth = async () => now[v];
  const logout = async (v, command) => { ran.push([v, ...command]); if (v === stays) return 'keychain is locked'; now[v] = OUT; return ''; };
  return { ...t, ran, logout, io: { ...t.io, logout } };
}
test('trio logout signs out one account, all of them, or nobody, with the vendor\'s own command', async () => {
  const all = { claude: IN, gpt: IN, gemini: OUT };
  const one = out(all, ['2']); assert.equal(await logOutMenu(one.team, one.io), true); assert.deepEqual(one.ran, [['gpt', 'my-codex', '--profile', 'x']]); assert.match(one.text(), /1 {2}Claude\n {2}2 {2}GPT\n {2}3 {2}All of them\n {2}4 {2}Nobody/); assert.match(one.text(), /GPT is signed out, also for the codex program itself/);
  const every = out(all); assert.equal(await logOutMenu(every.team, every.io, 'all'), true); assert.deepEqual(every.ran.map((x) => x[0]), ['claude', 'gpt']); assert.equal(every.asked.length, 0);
  for (const x of ['4', '', 'x', null]) { const no = out(all, [x]); await logOutMenu(no.team, no.io); assert.deepEqual(no.ran, []); assert.match(no.text(), /Nothing was changed/); }
  const none = out({ claude: OUT, gpt: OUT, gemini: OUT }); await logOutMenu(none.team, none.io); assert.match(none.text(), /No account is signed in/); await logOutMenu(none.team, none.io, 'gemini'); assert.match(none.text(), /Gemini is already signed out/); assert.deepEqual(none.ran, []);
  const bad = out(all, [], 'claude'); assert.equal(await logOutMenu(bad.team, bad.io, 'all'), false); assert.match(bad.text(), /Claude is still signed in\. It said: keychain is locked You can do it yourself: claude auth logout/); assert.match(bad.text(), /GPT is signed out/, 'one failing does not stop the next');
  assert.deepEqual(V.map((v) => LOGIN[v].out.join(' ')), ['auth logout', 'logout', 'logout']);
});
test('/logout asks which account, starts on nobody, and does nothing while the team works', async () => {
  const t = out({ claude: IN, gpt: IN, gemini: OUT }), notes = [], menus = []; let answer = '1'; await t.team.refreshAuth();
  const c = { team: t.team, store: { waiting: undefined, menu: async (q, list) => { menus.push(list); return answer; } }, note: (l, x) => notes.push(x), say() {} };
  await submit(c, '/logout'); assert.deepEqual(menus[0].map((x) => x.label), ['Nobody, stay signed in', 'Claude', 'GPT', 'All of them']); assert.match(notes.at(-1), /Nothing was changed/);
  await submit(c, '/logout nobody'); assert.match(notes.at(-1), /Example: \/logout gemini/); await submit(c, '/logout gemini'); assert.match(notes.at(-1), /already signed out/);
  let free; const busy = t.team.start(() => new Promise((ok) => { free = ok; })); await new Promise((r) => setTimeout(r, 20)); await submit(c, '/logout claude'); assert.match(notes.at(-1), /The team is working/); free(); await busy;
});
