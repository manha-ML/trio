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
const { signIn } = await import('../dist/ui/signin.js');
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
    install: async (v) => { installed.push(v); auth[v] = o.install?.(v) ?? OUT; },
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
  assert.match(a, /log in to first\?\n {2}1 {2}Claude .*\n {2}2 {2}GPT .*\n {2}3 {2}Gemini .*\n {2}4 {2}Skip, log in later/);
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
test('a missing program is installed only after a yes, and "off" takes it out of the menu', async () => {
  const none = { installed: false, signedIn: false, subscription: false };
  const yes = make({ claude: IN, gpt: IN, gemini: none }, ['1', '']);
  await signIn(yes.team, yes.io);
  assert.deepEqual(yes.installed, ['gemini']); assert.deepEqual(yes.opened, ['gemini']); assert.match(yes.menus()[0], /Gemini .*not installed yet/);
  const no = make({ claude: IN, gpt: IN, gemini: none }, ['1', 'n', '2']);
  await signIn(no.team, no.io);
  assert.deepEqual(no.installed, []); assert.deepEqual(no.opened, []);
  const off = make({ claude: IN, gpt: IN, gemini: none }, ['1', 'off']);
  await signIn(off.team, off.io);
  assert.deepEqual(off.installed, []); assert.equal(saved().members.gemini.enabled, false);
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
