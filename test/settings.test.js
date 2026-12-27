// What you set stays set, menus can be left without changing anything, and the screen names the real models.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { FakeAgent, tempRepo } from './helpers/fake-team.js';
import { DEFAULTS, Team, V, brain } from './helpers/shop.js';
import { open, wait } from './helpers/terminal.js';
process.env.WT_SESSION ??= 'test';
const { createElement: h } = await import('react');
const { HOME, loadConfig, saveConfig } = await import('../dist/core/config.js');
const { App } = await import('../dist/ui/app.js');
const { COMMANDS, submit } = await import('../dist/ui/commands.js');
const { Store } = await import('../dist/ui/store.js');
const opened = []; after(() => { for (const x of opened) { x.team.stop(); x.term?.close(); } });
const ENTER = '\r', DOWN = '\x1b[B', ESC = '\x1b';
const LISTS = {
  claude: [{ id: 'default', name: 'Default (recommended)', note: 'Big 5.6 · For complex work', efforts: ['low', 'high'], isDefault: true }, { id: 'big', name: 'Big 5.6', efforts: ['low', 'high'] }, { id: 'small', name: 'Small 5.6', efforts: ['low', 'high'] }],
  gpt: [{ id: 'gpt-6.3-star', name: 'GPT-6.3-Star', efforts: ['low', 'high'], isDefault: true }, { id: 'gpt-6.1-moon', name: 'GPT-6.1 Moon', efforts: ['low', 'high'] }],
  gemini: [{ id: 'gemini-helium', name: 'Gemini Helium', efforts: [], isDefault: true }],
};
async function start(o = {}) {
  const store = new Store(), cfg = o.cfg ?? structuredClone(DEFAULTS), lists = structuredClone(LISTS), notes = [];
  const team = new Team(cfg, tempRepo({ 'a.js': '1\n' }).dir, store, 'ask', () => Object.fromEntries(V.map((v) => { const a = new FakeAgent(v, brain(), []); a.auth = async () => ({ installed: true, signedIn: true, subscription: true }); a.models = async () => { if (!lists[v]) throw new Error('initialize got no answer in 60s'); return lists[v]; }; return [v, a]; })));
  team.on('event', (e) => store.hear(e));
  const ctx = { team, store, yolo: false, leave() {}, clear() {}, say: (text) => notes.push(text), note: (level, text) => { notes.push(text); store.add({ t: 'notice', level, text }, false); }, chats: { list: () => [], open() {}, fresh() {}, find: () => [], where: '' } };
  const term = o.screen ? await open(h(App, { ctx, history: [] }), { columns: 120, ...o.screen }) : undefined;
  opened.push({ term, team }); await team.refreshAuth();
  return { store, team, cfg, lists, notes, ctx, term, model: (a) => COMMANDS.find((x) => x.name === 'model').run(ctx, a) };
}
const saved = () => JSON.parse(readFileSync(join(HOME, 'config.json'), 'utf8')).members;

test('a model you set stays set: looking at the menu, and an AI that cannot list its models, change nothing', async () => {
  const t = await start(), set = { enabled: true, model: 'gpt-6.1-moon', effort: 'high' };
  await t.model('gpt gpt-6.1-moon high'); assert.deepEqual(saved().gpt, set);
  // Whoever only presses Enter in the menus gets what was set, because the cursor starts there.
  const seen = []; t.store.menu = async (q, c) => { const at = Math.max(0, c.findIndex((x) => x.now)); seen.push(c); return c[at].key; };
  await t.model('gpt'); assert.deepEqual(saved().gpt, set); assert.equal(seen.length, 2); assert.match(seen[0][0].label, /Let the manager decide +the best one for each task, otherwise 6\.3 Star/); assert.equal(seen[0][0].best, true);
  const other = await start(); other.cfg.members.gpt = { ...set }; other.lists.gpt = null; await other.model('gpt');
  assert.deepEqual(other.cfg.members.gpt, set); assert.deepEqual(saved().gpt, set); assert.match(other.notes.join('\n'), /initialize got no answer[\s\S]*Nothing was changed\. Still set: GPT 6\.1-moon · high/);
  await other.model('gpt new-one'); assert.deepEqual(other.cfg.members.gpt, { ...set, model: 'new-one' }, 'a model you typed is taken, and the effort stays');
  await t.model('moon'); assert.match(t.notes.at(-1), /"moon" is not one of the three/);
});

test('switching an AI off in one window keeps the model that another window chose for it', () => {
  const a = loadConfig(); a.members.claude = { enabled: true }; saveConfig(a); const b = loadConfig(), file = join(HOME, 'config.json'), all = JSON.parse(readFileSync(file, 'utf8'));
  // What the other window writes, while this one still remembers the old settings.
  writeFileSync(file, JSON.stringify({ ...all, members: { ...all.members, claude: { enabled: true, model: 'big', effort: 'high' } } })); b.members.claude.enabled = false; saveConfig(b);
  assert.deepEqual(loadConfig().members.claude, { enabled: false, model: 'big', effort: 'high' });
  const c = loadConfig(); c.members.claude = { enabled: true }; saveConfig(c); assert.deepEqual(loadConfig().members.claude, { enabled: true }, 'and a model can be taken out again');
});

test('Esc closes a menu without changing anything, and does not count towards stopping the team', async () => {
  const { term, team, cfg, store, notes } = await start({ screen: {} }); cfg.members.claude = { enabled: true, model: 'small', effort: 'high' }; let stopped = 0; team.stop = () => { stopped++; };
  await term.key(...'/model claude', ENTER); await term.see(/Which Claude model\?/); assert.match(term.text(), /▌ +3 +Small 5\.6 +\(in use\)/); assert.match(term.text(), /Let the manager decide +the best one for each task, otherwise Big 5\.6 +\(recommended\)/); assert.match(term.text(), /Esc close, change nothing/);
  await wait(700); await term.key(DOWN, ESC); await wait(100); assert.doesNotMatch(term.text(), /Which Claude model/); assert.match(term.text(), /what should we build/); assert.deepEqual(cfg.members.claude, { enabled: true, model: 'small', effort: 'high' }); assert.equal(notes.length, 0, 'no error either');
  void submit({ team, store, note() {} }, '/mode'); await term.see(/Which mode\?/); await term.key(ESC); await wait(100); await term.key(ESC); await wait(100); assert.equal(stopped, 0); assert.equal(team.gate.mode, 'ask');
});

test('the lines at the bottom name the exact model of every AI', async () => {
  const { term, team, cfg } = await start({ screen: { columns: 120 } }); await team.learnModels(); await wait(150);
  assert.match(term.text(), /Claude Big 5\.6 +\S+ GPT 6\.3 Star +\S+ Gemini Helium/); assert.match(term.text(), /manager Claude Big 5\.6 · high +advisor GPT 6\.3 Star · high/);
  cfg.members.gpt.model = 'gpt-6.1-moon'; team.emit('event', { t: 'tick' }); await term.see(/GPT 6\.1 Moon/);
  assert.equal(team.modelName('gpt', 'left-the-list'), 'left-the-list');
});
