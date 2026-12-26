// A vendor's program that does not answer in time. That happens on a busy computer, and must not switch an AI off for the rest of the day.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempHome } from './helpers/fake-team.js';
tempHome();
const { Gate } = await import('../dist/core/gate.js');
const { GeminiAgent } = await import('../dist/agents/gemini.js');
const { CodexAgent } = await import('../dist/agents/codex.js');
const PROGRAM = fileURLToPath(new URL('./helpers/slow-program.mjs', import.meta.url));

function make(Agent, silent, ...more) {
  const count = join(mkdtempSync(join(tmpdir(), 'busy-')), 'starts'), a = new Agent(new Gate('auto', {}), [process.execPath, PROGRAM, count, String(silent), ...more]);
  a.line.patience = 3000;
  return { a, starts: () => readFileSync(count, 'utf8').length, turn: (o = {}) => a.turn({ prompt: 'hi', cwd: tmpdir(), access: 'read', label: 'chat', ...o }) };
}
for (const [name, Agent, session] of [['Gemini', GeminiAgent, 'session/new'], ['GPT', CodexAgent, 'thread/start']]) describe(name, { concurrency: 3 }, () => {
  test('a silent program gets a second try with a fresh one', async () => {
    const t = make(Agent, 1); try { assert.equal((await t.turn()).text, 'hello from start 2'); assert.equal((await t.turn()).text, 'hello from start 2', 'and that one is kept'); assert.equal(t.starts(), 2); } finally { t.a.dispose(); }
  });
  test('a failure is not remembered, the next step works again', async () => {
    const t = make(Agent, 2); try { await assert.rejects(t.turn(), /gave no answer for 3 seconds, two times.*next step tries again/); assert.equal(t.starts(), 2); assert.equal((await t.turn()).text, 'hello from start 3'); } finally { t.a.dispose(); }
  });
  test('two steps at once share one program', async () => {
    const t = make(Agent, 1); try { const [x, y] = await Promise.all([t.turn({ label: 'T1' }), t.a.line.get()]); assert.equal(x.text, 'hello from start 2'); assert.ok(y); assert.equal(t.starts(), 2); } finally { t.a.dispose(); }
  });
  test('Esc works while it is still starting', async () => {
    const t = make(Agent, 9), stop = new AbortController(); t.a.line.patience = 20_000; let pressed = 0; setTimeout(() => { pressed = Date.now(); stop.abort(); }, 300);
    // From the key to the stop. How long a busy computer needs to start a program is not the question here.
    try { await assert.rejects(t.turn({ signal: stop.signal }), { name: 'StoppedError' }); assert.ok(pressed && Date.now() - pressed < 1000, `${Date.now() - pressed} ms`); } finally { t.a.dispose(); }
  });
  test('a program that stops answering later is replaced as well', async () => {
    const t = make(Agent, 0, session), rpc = await t.a.line.get(), call = rpc.call.bind(rpc); rpc.call = (m, p) => call(m, p, 700);
    try { await assert.rejects(t.turn(), /got no answer/); assert.equal((await t.turn()).text, 'hello from start 2'); } finally { t.a.dispose(); }
  });
});
test('a sign-in check that takes too long is not taken for "signed out"', async () => {
  const slow = join(mkdtempSync(join(tmpdir(), 'busy-')), 'x'), { run, TOO_LATE } = await import('../dist/core/proc.js');
  assert.equal((await run(process.execPath, ['-e', 'setTimeout(() => {}, 9000)'], { cwd: tmpdir(), ms: 300 })).code, TOO_LATE);
  const a = new CodexAgent(new Gate('auto', {}), [process.execPath, PROGRAM, slow, '9']); a.line.patience = 500;
  try { const s = await a.auth(); assert.deepEqual([s.installed, s.signedIn, s.noAnswer], [true, false, true]); } finally { a.dispose(); }
  const b = make(CodexAgent, 0); try { const s = await b.a.auth(); assert.deepEqual([s.signedIn, s.plan, s.noAnswer], [true, 'plus', undefined]); assert.match(s.version, /^\d+\.\d+/); } finally { b.a.dispose(); }
});
