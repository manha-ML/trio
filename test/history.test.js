import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FakeAgent, ScriptHost, j, tempHome, tempRepo } from './helpers/fake-team.js';
const HOME = tempHome();
const { History, redact } = await import('../dist/core/history.js');
const { Team } = await import('../dist/engine/team.js');
const { DEFAULTS } = await import('../dist/core/config.js');
const { Git } = await import('../dist/core/git.js');
const you = (text) => ({ t: 'msg', who: 'you', text });
const fakeKey = 'sk-' + 'ant-' + 'a1B2'.repeat(8);

test('a chat is saved outside the project, and only once something is said', () => {
  const repo = tempRepo({ 'a.txt': 'x' });
  const h = new History(repo.dir);
  h.add({ t: 'notice', level: 'info', text: 'started' });
  assert.deepEqual(History.list(repo.dir), []);
  h.add(you('add UPI checkout')); h.add({ t: 'msg', who: 'claude', role: 'manager', text: 'On it.' }); h.add({ t: 'tool', who: 'gpt', label: 'x', text: 'noise' });
  const list = History.list(repo.dir);
  assert.equal(list.length, 1); assert.equal(list[0].title, 'add UPI checkout'); assert.equal(list[0].messages, 2);
  assert.ok(History.dir(repo.dir).startsWith(HOME)); assert.equal(repo.g('status', '--porcelain').trim(), '');
  assert.equal(History.read(repo.dir, h.id).entries.length, 3, 'the notice from before the first message is kept, tool noise is not');
});

test('chats from before "git init" are still there after it, however the folder is spelled', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trio-plain-'));
  new History(realpathSync(dir)).add(you('hello before git'));
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  const { root } = await Git.find(dir); // git answers with forward slashes, also on Windows
  assert.equal(History.list(root).length, 1); assert.equal(History.dir(root), History.dir(dir));
});

test('keys are removed before anything is written', () => {
  const repo = tempRepo({ 'a.txt': 'x' }), h = new History(repo.dir);
  const keys = [fakeKey, 'ghp_' + 'A1b2'.repeat(9), 'AIza' + 'Sy0_'.repeat(9), 'AKIA' + 'ABCD'.repeat(4), 'rzp_live_' + 'Ab12'.repeat(4), '-----BEGIN RSA ' + 'PRIVATE KEY-----\nMIIabc\n-----END RSA ' + 'PRIVATE KEY-----'];
  h.add(you(`use these: ${keys.join(' and ')} thanks`));
  const disk = readFileSync(join(History.dir(repo.dir), `${h.id}.jsonl`), 'utf8');
  for (const k of keys) assert.ok(!disk.includes(k.slice(0, 24)), k.slice(0, 8));
  assert.match(disk, /key removed/); assert.match(disk, /thanks/);
  assert.equal(redact('skip this sketch and task-list'), 'skip this sketch and task-list');
});

test('more kinds of keys and passwords are removed, and ordinary text and code stay as they are', () => {
  const a = (n) => 'aB3d'.repeat(n);
  for (const [before, key, after] of [['', 'npm_' + a(9), ''], ['', 'glpat-' + a(5), ''], ['', 'whsec_' + a(8), ''], ['', 'SG.' + a(5) + '.' + a(8), ''], ['', 'hf_' + a(9), ''], ['', 'GOCSPX-' + a(7), ''], ['', 'ASIA' + 'ABCD'.repeat(4), ''],
    ['postgres://app:', 'S3cret' + 'Pw', '@db.example.com/x'], ['https://bot:', a(6), '@github.com/x/y'], ['DB_PASSWORD' + '=', 'S3cret' + 'Pw99', ''], ['STRIPE_SECRET_KEY' + ': "', 'abc' + '12345678', '"'], ['"password"' + ': "', 'hunter' + '2hunter2', '"'], ['Authorization: Bearer ', a(8), '']])
    assert.equal(redact(`x ${before}${key}${after} y`), `x ${before}[key removed]${after} y`, `${before}${key.slice(0, 6)}`);
  for (const s of ['const token = getToken(user1);', 'API_KEY=process.env.API_KEY2', 'password: string; // min 8', 'MAX_TOKENS=100000', 'http://localhost:3000/a@b', 'commit 86d91d4c0f0b1a2c3d4e5f60718293a4b5c6d7e8', 'sk-learn', 'npm_config_registry', 'git@github.com:a/b.git', 'if (password.length < 12) return "password too short";'])
    assert.equal(redact(s), s);
});

test('a key pasted into a task is in no file trio writes and reaches no AI; what is saved can still be read', async () => {
  const repo = tempRepo({ 'a.txt': 'x' }), log = [], notes = [], half = '-----BEGIN ' + 'PRIVATE KEY-----\nMIIabc'; // no END line: it must not swallow the rest of the file
  const team = new Team(structuredClone(DEFAULTS), repo.dir, new ScriptHost(), 'auto', () => Object.fromEntries(['claude', 'gpt', 'gemini'].map((v) => [v, new FakeAgent(v, async (_v, o) => (o.label === 'idea' ? j({ approach: `I saw ${fakeKey}`, decisions: [] }) : { text: `it says ${fakeKey}` }), log)])));
  team.on('event', (e) => e.t === 'notice' && notes.push(e.text)); await team.refreshAuth();
  await team.start(() => team.askAll('q')); await team.start(() => team.team(`use ${fakeKey} and ${half}`));
  const files = readdirSync(HOME, { recursive: true }).map(String).filter((f) => /\.(json|jsonl|md)$/.test(f) && !f.startsWith('wt'));
  assert.ok(files.some((f) => f.endsWith('log.jsonl')) && files.some((f) => f.endsWith('run.json')));
  for (const f of files) { const text = readFileSync(join(HOME, f), 'utf8'); assert.ok(!text.includes(fakeKey) && !text.includes('MIIabc'), f); if (f.endsWith('run.json')) assert.equal(JSON.parse(text).id, team.run.id); }
  assert.ok(log.filter((x) => x.label === 'idea').every((x) => !x.prompt.includes(fakeKey))); assert.match(notes.join('\n'), /It was left out/);
});

test('reopen, search, typed-line recall, and a half-written last line does not break reading', () => {
  const repo = tempRepo({ 'a.txt': 'x' }), a = new History(repo.dir);
  a.add(you('first chat about GST invoices')); a.add({ t: 'msg', who: 'gpt', text: 'Use HSN codes.' }); a.saveState({ chats: { gpt: 'thread-1' }, seen: { gpt: 2 } });
  const b = new History(repo.dir); b.add(you('second chat about seller payouts'));
  appendFileSync(join(History.dir(repo.dir), `${a.id}.jsonl`), '{"t":"msg","who":"you","te');
  const again = new History(repo.dir, a.id);
  assert.equal(again.length, 2); assert.deepEqual(again.state, { chats: { gpt: 'thread-1' }, seen: { gpt: 2 } });
  again.add(you('one more')); assert.equal(History.read(repo.dir, a.id).entries.length, 3);
  assert.equal(History.list(repo.dir).length, 2);
  const hit = History.find(repo.dir, 'hsn'); assert.equal(hit.length, 1); assert.equal(hit[0].who, 'GPT');
  assert.deepEqual(History.inputs(repo.dir).sort(), ['first chat about GST invoices', 'one more', 'second chat about seller payouts'].sort());
});

test('the saved chat is shared memory: a new manager, or an AI that was not in the room, is caught up', async () => {
  const repo = tempRepo({ 'a.txt': 'x' }), log = [], h = new History(repo.dir);
  const brain = async (v, o) => (o.label === 'manager' ? j({ route: 'answer', reply: `${v} says ok`, brief: '', kind: 'other', why: '' }) : { text: `${v} chat reply` });
  const cfg = structuredClone(DEFAULTS);
  const team = new Team(cfg, repo.dir, new ScriptHost(), 'ask', () => Object.fromEntries(['claude', 'gpt', 'gemini'].map((v) => [v, new FakeAgent(v, brain, log)])));
  team.memory = h; team.on('event', (e) => h.add(e)); team.on('chats', () => h.saveState(team.chatState()));
  await team.refreshAuth();
  const say = async (text, fn) => { h.add(you(text)); await team.start(() => fn(text)); };
  await say('our tax rate is 18 percent', (t) => team.message(t));
  assert.ok(!log[0].prompt.includes('Earlier in this chat'), 'nothing to catch up on in a new chat');
  await say('and shipping is free', (t) => team.message(t));
  assert.ok(!log[1].prompt.includes('Earlier in this chat'), 'the manager was there for all of it');
  await say('@gpt check the totals', () => team.chat('gpt', 'check the totals'));
  assert.match(log[2].prompt, /tax rate is 18 percent/); assert.match(log[2].prompt, /claude says ok/);
  assert.equal(log[2].prompt.split('check the totals').length, 2, 'the new message must not be repeated as history');
  await say('what did GPT find?', (t) => team.message(t));
  assert.match(log[3].prompt, /gpt chat reply/); assert.ok(!log[3].prompt.includes('18 percent'), 'only the missed part is sent');
  cfg.manager = { vendor: 'gemini' };
  await say('you are the manager now', (t) => team.message(t));
  assert.equal(log[4].vendor, 'gemini'); assert.match(log[4].prompt, /18 percent/); assert.match(log[4].prompt, /shipping is free/);

  // Close trio, open it again and continue: sessions and what each AI has seen come back.
  const h2 = new History(repo.dir, h.id), log2 = [];
  const lost = async (v, o) => { if (v === 'gemini' && o.session) throw new Error('No conversation found with that id'); return brain(v, o); };
  const team2 = new Team(cfg, repo.dir, new ScriptHost(), 'ask', () => Object.fromEntries(['claude', 'gpt', 'gemini'].map((v) => [v, new FakeAgent(v, lost, log2)])));
  team2.memory = h2; team2.on('event', (e) => h2.add(e)); team2.restoreChatState(h2.state); await team2.refreshAuth();
  h2.add(you('still there?')); await team2.start(() => team2.message('still there?'));
  assert.equal(log2.length, 2); assert.ok(log2[0].session, 'first it tries the old conversation');
  assert.equal(log2[1].session, undefined); assert.match(log2[1].prompt, /18 percent/, 'then it starts fresh from the saved chat');
  assert.equal(h2.entries.at(-1).text, 'gemini says ok');
});
