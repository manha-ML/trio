// Plan usage: every AI in the same direction, printed as soon as it answers, and never a guess.
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { FakeAgent, ScriptHost } from './helpers/fake-team.js';
import { DEFAULTS, Team, V } from './helpers/shop.js';
const { quotaIn } = await import('../dist/agents/gemini.js');
const { versions } = await import('../dist/core/version.js');
const { submit } = await import('../dist/ui/commands.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function make(quota) {
  const said = [], team = new Team(structuredClone(DEFAULTS), tmpdir(), new ScriptHost(), 'ask', () => Object.fromEntries(V.map((v) => { const a = new FakeAgent(v, () => '', []); a.auth = async () => ({ installed: true, signedIn: true, subscription: true, plan: 'pro', version: `9.${V.indexOf(v)}.0` }); a.quota = () => quota[v](); return [v, a]; })));
  await team.refreshAuth(); return { team, said, c: { team, store: {}, say: (t) => said.push(t), note: (l, t) => said.push(t), chats: { list: () => [] } } };
}

test("Gemini's words about what is left become how much is used, like the others", () => {
  const at = Date.parse('2027-01-02T17:26:50Z');
  assert.deepEqual(quotaIn('Some Models\tWeekly Limit Remaining\t80%\t2027-01-02T17:26:50Z\nSome Models\t5-Hour Limit Used\t12.4%\t\n'), [{ name: 'Some Models, weekly', usedPercent: 20, resetsAt: at }, { name: 'Some Models, 5-hour', usedPercent: 12 }]);
  assert.deepEqual(quotaIn('Please update first'), [{ name: '', text: 'Please update first' }], 'anything else is shown as it is'); assert.deepEqual(quotaIn('\n'), []);
});

test('/usage prints each AI as soon as it answers, and says so when one tells nothing', async () => {
  const t = await make({ claude: async () => [], gpt: async () => [{ name: '5-hour', usedPercent: 34, resetsAt: Date.now() + 3600_000 }, { name: 'weekly', usedPercent: 100 }], gemini: async () => { await wait(300); throw new Error('no network'); } });
  const done = submit(t.c, '/usage'); await wait(100); assert.equal(t.said.length, 2, 'the slow one is not waited for'); await done; const s = t.said.join('\n');
  assert.match(s, /\*\*GPT\*\* pro plan\n- 5-hour: ███░{7} 34% used, 66% left, resets \S.*\n- weekly: █{10} 100% used, 0% left/); assert.match(s, /\*\*Claude\*\*.*\n- Claude only tells this along with an answer/); assert.match(s, /\*\*Gemini\*\*.*\n- could not be read: no network/);
  t.said.length = 0; t.team.auth.gpt = { installed: true, signedIn: false, subscription: false }; await submit(t.c, '/usage gpt'); assert.deepEqual(t.said, ['**GPT** is signed out. Run /login gpt']); await submit(t.c, '/usage x'); assert.match(t.said.at(-1), /Example: \/usage gpt/);
});

test('/status and /version do not wait for a slow program', async () => {
  const t = await make(Object.fromEntries(V.map((v) => [v, async () => { throw new Error('asked for the plan'); }])));
  await submit(t.c, '/status'); assert.match(t.said[0], /Claude.*9\.0\.0.*signed in, pro plan[\s\S]*Plan limits: \/usage/);
  const lines = await versions({ ...DEFAULTS, commands: Object.fromEntries(V.map((v) => [v, [process.execPath]])) }, { claude: '9.0.0', gpt: '9.1.0' }); assert.match(lines[1], /9\.0\.0/); assert.match(lines[3], new RegExp(process.versions.node.replaceAll('.', '\\.')), 'one that is not known is asked');
});
test('the tokens Gemini wrote are found where its programs really put them', async () => {
  const { written } = await import('../dist/agents/gemini.js');
  assert.equal(written({ sessionUpdate: 'usage_update', used: 11775, size: 1048576, _meta: { antigravity: { turnUsage: { inputTokens: 13895, outputTokens: 199, thoughtTokens: 93, totalTokens: 23427 } } } }), 199);
  assert.equal(written({ stopReason: 'end_turn', usage: { inputTokens: 16091, outputTokens: 328 } }), 328); assert.equal(written({ stopReason: 'end_turn', _meta: { quota: { token_count: { input_tokens: 5, output_tokens: 7 } } } }), 7);
  assert.equal(written({ sessionUpdate: 'usage_update', used: 0, size: 1048576 }), null, 'how full its memory is, is not what it wrote'); assert.equal(written({}), null);
});
